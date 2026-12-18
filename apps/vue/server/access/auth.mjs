import {createHmac,randomBytes,randomInt,randomUUID,timingSafeEqual} from 'node:crypto'
import {Fault,audit,day,fields,hash,transaction,valid} from './db.mjs'

export function address(value){
  valid(typeof value==='string')
  const email=value.trim().toLowerCase()
  valid(email.length<=254&&/^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(email),
    'Проверьте адрес электронной почты.')
  return email
}

export function throttle(db,key,now,limit){
  const hits=db.prepare(
    'INSERT INTO rates VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET hits=hits+1 RETURNING hits'
  )
  db.prepare('DELETE FROM rates WHERE expiresAt<=?').run(now)
  if(hits.get(hash(key),now+900000).hits>limit)
    throw new Fault(429,'limit','Слишком много попыток. Повторите через 15 минут.')
}

// Only a successful challenge can create a session. A process restart invalidates
// unconsumed login codes without storing a low-entropy verifier in the database.
export function authentication(db,{adminEmail,sendCode,now}){
  const admin=adminEmail?address(adminEmail):null
  // A new owner needs a fresh login. Removing a role demotes old sessions permanently.
  db.prepare('UPDATE sessions SET admin=0 WHERE admin=1 AND userId NOT IN (SELECT id FROM accounts WHERE email=?)').run(admin)
  const secret=randomBytes(32)
  const digest=(email,code)=>createHmac('sha256',secret).update(email+'\n'+code).digest()
  const cookie='plottery_access'
  const lifetime=7*day
  function token(req){
    const entry=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='))
    return entry?hash(entry.slice(cookie.length+1)):null
  }
  function member(req){
    const account=db.prepare( `
      SELECT a.id,a.email,a.createdAt,s.admin FROM sessions s JOIN accounts a ON s.userId=a.id
      WHERE s.digest=? AND s.expiresAt>?
    `).get(token(req),now())
    if(!account)return null
    return {...account,admin:Boolean(account.admin&&account.email===admin)}
  }
  function cookieHeader(req,value){
    return cookie+'='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+(value?lifetime/1000:0)
      +(req.socket.encrypted||req.securePilot?'; Secure':'')
  }
  async function request(body,ip){
    fields(body,'email')
    const email=address(body.email)
    const at=now()
    throttle(db,'request:'+ip,at,40)
    throttle(db,'mail:'+email,at,4)
    const code=randomInt(1000000).toString().padStart(6,'0')
    const otp=digest(email,code).toString('hex')
    db.prepare('DELETE FROM challenges WHERE expiresAt<=?').run(at)
    db.prepare('INSERT OR REPLACE INTO challenges VALUES(?,?,?,0)').run(email,otp,at+600000)
    try{await sendCode({email,code})}
    catch{
      db.prepare('DELETE FROM challenges WHERE email=? AND digest=?').run(email,otp)
      throw new Fault(503,'delivery','Не удалось доставить код. Повторите попытку позже.')
    }
    audit(db,at,'request')
    return {ok:true}
  }
  function verify(req,body){
    fields(body,'email','code')
    const email=address(body.email)
    const at=now()
    throttle(db,'verify:'+req.socket.remoteAddress,at,80)
    valid(typeof body.code==='string'&&/^[0-9]{6}$/.test(body.code),'Введите шесть цифр из письма.')
    const value=randomBytes(32).toString('hex')
    const ok=transaction(db,()=>{
      // The failed attempt must be committed, not rolled back with a 401.
      const row=db.prepare(`
        UPDATE challenges SET attempts=attempts+1 WHERE email=? AND attempts<5 AND expiresAt>? RETURNING digest
      `).get(email,at)
      if(!row||!timingSafeEqual(Buffer.from(row.digest,'hex'),digest(email,body.code)))return false
      db.prepare('DELETE FROM challenges WHERE email=?').run(email)
      db.prepare('INSERT OR IGNORE INTO accounts VALUES(?,?,?)').run(randomUUID(),email,at)
      const {id}=db.prepare('SELECT id FROM accounts WHERE email=?').get(email)
      db.prepare('DELETE FROM sessions WHERE expiresAt<=? OR digest=?').run(at,token(req))
      db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(value),id,at+lifetime,Number(email===admin))
      audit(db,at,'verify',id)
      return true
    })
    if(!ok)throw new Fault(401,'invalid','Код неверный или истёк. Запросите новый код.')
    req.headers.cookie=cookie+'='+value
    return cookieHeader(req,value)
  }
  function logout(req,actorId){
    transaction(db,()=>{
      db.prepare('DELETE FROM sessions WHERE digest=?').run(token(req))
      audit(db,now(),'logout',actorId)
    })
    return cookieHeader(req,'')
  }
  return {admin,request,verify,logout,member}
}
