import {initialize,guest,visitCookie,observe,linkGuest,insights} from './observation.mjs'
import {authentication,throttle} from './auth.mjs'
import {Fault,audit,day,fields,openDatabase,requestId,valid} from './db.mjs'
import {expiration,mutate} from './ledger.mjs'
import {dashboard,session} from './views.mjs'

const localHost=/^(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?$/
const localIPs=new Set(['127.0.0.1','::1','::ffff:127.0.0.1'])
const post={
  access:new Set(['request','verify','logout','observe','orders','cancel','redeem']),
  admin:new Set(['confirm','cancel','refund','batch','revoke','extend','terminate'])
}
function route(path){
  if(path==='/api/admin')return {admin:true,action:'admin',method:'GET'}
  if(path==='/api/access/session' || path==='/api/access/pro')
    return {admin:false,action:path.split('/').at(-1),method:'GET'}
  const match=/^\/api\/(access|admin)\/([a-z]+)$/.exec(path)
  if(match && post[match[1]].has(match[2]))return {admin:match[1]==='admin',action:match[2],method:'POST'}
}
function local(req,origin){
  const {headers,socket}=req
  const host=headers.host
  const expected=(socket.encrypted||origin?.startsWith('https://')?'https://':'http://')+host
  return localIPs.has(socket.remoteAddress) && localHost.test(host)
    && (!origin || expected===origin)
    && !Object.keys(headers).some(name=>name==='forwarded'||name.startsWith('x-forwarded-'))
    && ((req.method==='GET'||req.method==='HEAD') && headers.origin===undefined || headers.origin===expected)
}

async function json(req){
  if(!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']||''))
    throw new Fault(415,'invalid','Нужны данные в формате JSON.')
  const chunks=[]
  let size=0
  for await(const chunk of req){
    size+=chunk.length
    if(size>4096)throw new Fault(413,'invalid','Слишком большой запрос.')
    chunks.push(chunk)
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
  catch{throw new Fault(400,'invalid','Неверный формат данных.')}
}
function send(res,status,value){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff'})
  res.end(JSON.stringify(value))
  return true
}

export function createAccess({filename=':memory:',origin,adminEmail,sendCode,operationsStatus=()=>null,now=Date.now}={}){
  if(origin!==undefined){
    const url=new URL(origin)
    valid(origin===url.origin && localHost.test(url.host) && ['http:','https:'].includes(url.protocol))
  }
  const db=openDatabase(filename)
  let auth
  try{initialize(db);auth=authentication(db,{adminEmail,sendCode,now})}
  catch(error){db.close();throw error}
  const account=req=>local(req,origin)?auth.member(req):null
  let cleaned=-1
  const pro=member=>Boolean(member && expiration(db,member.id)>now())

  async function handler(req,res){
    const path=req.url.split('?')[0]
    if(!/^\/api\/(?:admin|access)(?:\/|$)/.test(path))return false
    const match=route(path)
    let actor
    try{
      if(!match)throw new Fault(404,'missing','Действие не найдено.')
      const {admin,action,method}=match
      if(req.method!==method)throw new Fault(405,'invalid','Метод недоступен.')
      if(!local(req,origin))throw new Fault(403,'denied','Запросите действие на локальном сайте.')
      req.securePilot=origin?.startsWith('https://')
      const body=method==='POST'?await json(req):null
      actor=auth.member(req)
      if(admin || !['session','request','verify','logout','observe'].includes(action)){
        if(!actor)throw new Fault(401,'denied','Войдите по электронной почте.')
        if(admin&&!actor.admin)throw new Fault(403,'denied','Только для администратора.')
      }
      const at=now()
      switch(action){
        case 'session':return send(res,200,session(db,at,actor))
        case 'request':return send(res,200,await auth.request(body,req.socket.remoteAddress))
        case 'observe':{
          throttle(db,'stats:'+req.socket.remoteAddress,at,1500)
          if(cleaned!==Math.floor(at/day)){
            cleaned=Math.floor(at/day)
            db.prepare('DELETE FROM observations WHERE bucket<?').run(cleaned-30)
          }
          observe(db,at,actor?.id??guest(req),body)
          return send(res,200,{ok:true})
        }
        case 'verify':{
          const visitor=guest(req)
          res.setHeader('Set-Cookie',auth.verify(req,body))
          const member=auth.member(req)
          try{linkGuest(db,visitor,member.id)}catch{ /* Analytics cannot block sign-in. */ }
          if(visitor)res.appendHeader('Set-Cookie',visitCookie(req))
          return send(res,200,session(db,at,member))
        }
        case 'logout':
          fields(body)
          res.setHeader('Set-Cookie',auth.logout(req,actor?.id))
          if(guest(req))res.appendHeader('Set-Cookie',visitCookie(req))
          return send(res,200,session(db,at,null))
        case 'pro':
          if(!pro(actor))throw new Fault(403,'expired','Для этого действия нужен активный Pro.')
          return send(res,200,{ok:true})
        case 'admin':return send(res,200,{...dashboard(db,at,auth.admin),insights:{...insights(db,at),service:operationsStatus()}})
        default:{
          const result=mutate(db,at,actor.id,admin,action,body)
          return send(res,200,admin?result:session(db,at,actor))
        }
      }
    }catch(error){
      const fault=error instanceof Fault?error:new Fault(500,'internal','Не удалось завершить действие.')
      // Never persist request values, remote messages or arbitrary route names.
      if(match)try{audit(db,now(),match.action,actor?.id,null,fault.reason)}catch{/* storage unavailable */}
      return send(res,fault.status,{error:fault.message})
    }
  }

  return {
    handler:(req,res)=>requestId.run(res.getHeader('X-Request-Id'),()=>handler(req,res)),
    db,
    visit(req,res){req.securePilot=origin?.startsWith('https://');if(!guest(req))res.appendHeader('Set-Cookie',visitCookie(req))},
    ownerId:req=>account(req)?.id??null,
    canUsePro:req=>pro(account(req)),
    isAdmin:req=>Boolean(account(req)?.admin),
    close:()=>db.close()
  }
}
