import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createServer} from 'node:http'
import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {createAccess} from '../server/access/index.mjs'
import {copyLedger} from '../server/access/snapshot.mjs'
import {day} from '../server/access/db.mjs'

const owner='owner@example.test',client='buyer@example.test',other='reader@example.test'
const newBatch=()=>({requestId:randomUUID(),days:30,count:2,label:'Партия 1'})
const payment=orderId=>({orderId,amount:390,currency:'RUB',reference:'TEST-001'})
function files(t){
  t.stops=[]
  const dir=mkdtempSync(join(tmpdir(),'plottery-ledger-'))
  t.after(async()=>{
    for(const stop of t.stops)await stop()
    rmSync(dir,{recursive:true,force:true})
  })
  return name=>join(dir,name+'.sqlite')
}

async function site(t,options={}){
  const inbox=new Map()
  let now=1800000000000
  let access
  const server=createServer(async(req,res)=>{
    if(await access.handler(req,res))return
    res.end(JSON.stringify({id:access.ownerId(req),admin:access.isAdmin(req),pro:access.canUsePro(req)}))
  })
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
  const origin='http://127.0.0.1:'+server.address().port
  access=createAccess({origin,adminEmail:owner,now:()=>now,sendCode:async({email,code})=>inbox.set(email,code),...options})
  async function stop(){
    if(!server.listening)return
    await new Promise(resolve=>server.close(resolve))
    access.close()
  }
  if(t.stops)t.stops.push(stop)
  else t.after(stop)
  async function raw(path='access/session',data,cookie='',headers={}){
    const post=data!==undefined
    const response=await fetch(origin+'/api/'+path,{
      headers:{origin,cookie,'content-type':'application/json',...headers},
      method:post?'POST':'GET',body:post?JSON.stringify(data):undefined
    })
    if(path!=='protected')assert.equal(response.headers.get('cache-control'),'no-store')
    return {cookie:response.headers.get('set-cookie'),status:response.status,result:await response.json()}
  }
  async function call(path,data,cookie,status=200,headers){
    const answer=await raw(path,data,cookie,headers)
    assert.equal(answer.status,status,path+' '+JSON.stringify(answer.result))
    if(status>=400)assert.deepEqual(Object.keys(answer.result),['error'])
    return answer.result
  }
  async function login(email,oldCookie){
    assert.deepEqual(await call('access/request',{email}),{ok:true})
    const code=inbox.get(email.trim().toLowerCase())
    assert.match(code,/^\d{6}$/)
    const answer=await raw('access/verify',{email,code},oldCookie)
    assert.equal(answer.status,200)
    assert.match(answer.cookie,/HttpOnly; SameSite=Strict;/)
    return {cookie:answer.cookie.split(';')[0],user:answer.result.user,code}
  }
  return {raw,call,login,inbox,stop,now:()=>now,advance:ms=>{now+=ms}}
}

test('Email is single-use, attempt- and time-limited, sessions rotate and logout isolates devices',async t=>{
  const {call,login,advance,inbox}=await site(t)
  const {user,cookie,code}=await login('  BUYER@example.test  ')
  assert.equal(user.email,client)
  assert.equal(user.pro,false)
  await call('access/verify',{email:client,code},'',401)
  const second=await login(client)
  assert.equal(second.user.id,user.id)
  assert.notEqual(second.cookie,cookie)
  assert.equal((await call('access/logout',{},second.cookie)).user,null)
  assert.equal((await call(undefined,undefined,second.cookie)).user,null)
  assert.deepEqual((await call(undefined,undefined,cookie)).user,user)
  const renewed=await login(client,cookie)
  assert.equal((await call(undefined,undefined,cookie)).user,null)
  await call('access/request',{email:other})
  const valid=inbox.get(other)
  const wrong=valid==='000000'?'111111':'000000'
  for(let i=0;i<5;i++)await call('access/verify',{email:other,code:wrong},'',401)
  await call('access/verify',{email:other,code:valid},'',401)
  await call('access/request',{email:other})
  advance(10*60000)
  await call('access/verify',{email:other,code:inbox.get(other)},'',401)
  await call('access/request',{email:other})
  await call('access/request',{email:other})
  await call('access/request',{email:other},'',429)
  advance(7*day)
  assert.equal((await call(undefined,undefined,renewed.cookie)).user,null)
})

test('Email transport failure cannot log a user in, no default credentials',async t=>{
  let code
  const {call}=await site(t,{sendCode:async msg=>{code=msg.code;throw Error('sensitive')}})
  const error=await call('access/request',{email:client},'',503)
  assert.doesNotMatch(error.error,/sensitive/)
  await call('access/verify',{email:client,code},'',401)
  const empty=await site(t,{adminEmail:undefined,sendCode:undefined})
  await empty.call('access/request',{email:owner},'',503)
})

test('Origin, bounded JSON, route allowlists, server-side checks and administrator change',async t=>{
  const file=files(t)('test')
  const initial=await site(t,{filename:file})
  const {call,login}=initial
  const admin=await login(owner),buyer=await login(client)
  await call('admin',undefined,'',401)
  await call('admin',undefined,buyer.cookie,403)
  await call('admin/extend',{userId:buyer.user.id,days:30,requestId:randomUUID()},buyer.cookie,403)
  await call('access/orders',{days:30,amount:0},buyer.cookie,400)
  await call('access/orders',{days:29},buyer.cookie,400)
  await call('access/orders',{days:30},buyer.cookie,403,{origin:'http://example.test'})
  await call('access/orders',{days:30},buyer.cookie,403,{'x-forwarded-host':'example.test'})
  await call('access/orders',{days:30},buyer.cookie,415,{'content-type':'text/plain'})
  await call('access/request',{email:'a'.repeat(4096)},buyer.cookie,413)
  await call('access/verify',undefined,buyer.cookie,405)
  await call('access/confirm',{},buyer.cookie,404)
  await call('access/pro',undefined,buyer.cookie,403)
  await call('access/pro',undefined,'',401)
  assert.deepEqual(await call('protected',undefined,admin.cookie),{id:admin.user.id,admin:true,pro:false})
  const {summary,events}=await call('admin',undefined,admin.cookie)
  assert.equal(summary.active,0)
  assert.ok(summary.errors>=8)
  assert.doesNotMatch(JSON.stringify(events),/@|plottery_access|example\.test/)
  initial.advance(day)
  assert.equal((await call('admin',undefined,admin.cookie)).summary.errors,0)
  await initial.stop()
  const changed=await site(t,{filename:file,adminEmail:client})
  await changed.call('admin',undefined,admin.cookie,403)
  await changed.call('admin',undefined,buyer.cookie,403)
  const fresh=await changed.login(client)
  assert.equal(fresh.user.admin,true)
  await changed.call('admin',undefined,fresh.cookie)
  await changed.stop()
  const returned=await site(t,{filename:file})
  await returned.call('admin',undefined,admin.cookie,403)
  await returned.call('admin',undefined,fresh.cookie,403)
  assert.equal((await returned.login(owner)).user.admin,true)
})

test('Pending order, verification, deduplication, queued access and partial unused time refund',async t=>{
  const {call,login,now,advance}=await site(t)
  const {cookie:admin}=await login(owner)
  const buyer=await login(client)
  const rival=await login(other)
  const {orders}=await call('access/orders',{days:30},buyer.cookie)
  assert.deepEqual((await call('access/orders',{days:30},buyer.cookie)).orders,orders)
  const orderId=orders[0].id
  await call('access/cancel',{orderId},rival.cookie,404)
  const details=payment(orderId)
  await call('admin/confirm',{...details,amount:1},admin,400)
  await call('admin/confirm',{...details,currency:'USD'},admin,400)
  await call('admin/confirm',{...details,reference:'?'},admin,400)
  await call('admin/confirm',details,buyer.cookie,403)
  await call('access/pro',undefined,buyer.cookie,403)
  await Promise.all([1,2].map(()=>call('admin/confirm',details,admin)))
  await call('admin/confirm',{...details,reference:'TEST-002'},admin,409)
  await call('admin/cancel',{orderId},admin,409)
  const rivalOrder=(await call('access/orders',{days:30},rival.cookie)).orders[0].id
  await call('admin/confirm',payment(rivalOrder),admin,409)
  await call('access/pro',undefined,buyer.cookie)
  assert.deepEqual(await call('protected',undefined,buyer.cookie),{id:buyer.user.id,admin:false,pro:true})
  const second=(await call('access/orders',{days:150},buyer.cookie)).orders[0]
  assert.equal(second.amount,1190)
  await call('admin/confirm',{...payment(second.id),amount:1190,reference:'TEST-002'},admin)
  assert.equal((await call(undefined,undefined,buyer.cookie)).user.expiresAt,now()+180*day)
  advance(5*day)
  await call('admin/refund',{orderId},admin)
  await call('admin/refund',{orderId},admin)
  await call('admin/confirm',details,admin,409)
  await call('admin/confirm',payment(rivalOrder),admin,409)
  assert.equal((await call(undefined,undefined,buyer.cookie)).user.expiresAt,now()+150*day)
  const summary=(await call('admin',undefined,admin)).summary
  assert.equal(summary.refunded,390)
  assert.equal(summary.net,1190)
  assert.equal(summary.paid,1)
  assert.equal(summary.pending,1)
  await call('access/cancel',{orderId:rivalOrder},rival.cookie)
  await call('admin/confirm',{...payment(rivalOrder),reference:'TEST-003'},admin,409)
  await call('admin/refund',{orderId:second.id},admin)
  await call('access/pro',undefined,buyer.cookie,403)
})

test('Expired, manually extended, terminated and reissued grants keep distinct intervals',async t=>{
  const {call,login,now,advance}=await site(t)
  let {cookie:admin}=await login(owner)
  let buyer=await login(client)
  const userId=buyer.user.id
  const extend={userId,days:30,requestId:randomUUID()}
  await call('admin/extend',extend,admin)
  await call('admin/extend',extend,admin)
  await call('admin/extend',{...extend,days:150},admin,409)
  assert.equal((await call(undefined,undefined,buyer.cookie)).user.expiresAt,now()+30*day)
  advance(30*day-1)
  buyer=await login(client)
  await call('access/pro',undefined,buyer.cookie)
  advance(1)
  await call('access/pro',undefined,buyer.cookie,403)
  admin=(await login(owner)).cookie
  const order=(await call('access/orders',{days:30},buyer.cookie)).orders[0]
  await call('admin/confirm',payment(order.id),admin)
  await call('admin/terminate',{userId},admin)
  await call('admin/confirm',payment(order.id),admin)
  await call('admin/extend',extend,admin)
  await call('access/pro',undefined,buyer.cookie,403)
  await call('admin/extend',{...extend,requestId:randomUUID()},admin)
  await call('admin/refund',{orderId:order.id},admin)
  assert.equal((await call(undefined,undefined,buyer.cookie)).user.expiresAt,now()+30*day)
})

test('Two SQLite connections, one activation, replays and revocations never recover a grant',async t=>{
  const filename=files(t)('test')
  const {call,login,raw,now}=await site(t,{filename})
  const peer=await site(t,{filename})
  const {cookie:admin}=await login(owner)
  const a=await login(client),b=await peer.login(other)
  const batch=newBatch()
  await call('admin/batch',{...batch,count:101},admin,400)
  await call('admin/batch',{...batch,label:'<>'},admin,400)
  const {codes,batchId}=await call('admin/batch',batch,admin)
  assert.deepEqual(await call('admin/batch',batch,admin),{ok:true,batchId,codes:[],duplicate:true})
  await call('admin/batch',{...batch,count:4},admin,409)
  const redeem={code:codes[0].toLowerCase().replaceAll('-',' ')}
  const results=await Promise.all([raw('access/redeem',redeem,a.cookie),peer.raw('access/redeem',redeem,b.cookie)])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
  const winner=results[0].status===200?a:b
  assert.equal((await call('access/redeem',redeem,winner.cookie)).user.expiresAt,now()+30*day)
  const view=await call('admin',undefined,admin)
  assert.ok(!JSON.stringify(view).includes(codes[0]))
  assert.equal(view.summary.active,1)
  assert.equal(view.summary.redeemed,1)
  assert.equal(view.summary.available,1)
  assert.equal(view.batches[0].redeemed,1)
  const used=view.codes.find(c=>c.status==='redeemed')
  await call('admin/revoke',{codeId:used.id},admin,409)
  const codeId=view.codes.find(c=>c.status==='available').id
  await call('admin/revoke',{codeId},admin)
  await call('access/redeem',{code:codes[1]},winner.cookie,409)
  await call('admin/terminate',{userId:winner.user.id},admin)
  assert.equal((await call('access/redeem',redeem,winner.cookie)).user.pro,false)
  for(let i=0;i<8;i++)await call('access/redeem',{code:'bad'},winner.cookie,400)
  await call('access/redeem',{code:'bad'},winner.cookie,429)
})

test('Snapshot and restore preserve finance and consumed codes, never replace existing files or restore sessions',async t=>{
  const path=files(t)
  const source=await site(t,{filename:path('source')})
  const admin=await source.login(owner)
  const buyer=await source.login(client)
  const order=(await source.call('access/orders',{days:30},buyer.cookie)).orders[0]
  await source.call('admin/confirm',payment(order.id),admin.cookie)
  const {codes}=await source.call('admin/batch',newBatch(),admin.cookie)
  await source.call('access/redeem',{code:codes[0]},buyer.cookie)
  await source.call('access/request',{email:other})
  await copyLedger(path('source'),path('backup'))
  await assert.rejects(copyLedger(path('source'),path('backup')),{code:'EEXIST'})
  await copyLedger(path('backup'),path('restored'))
  const database=new DatabaseSync(path('restored'),{readOnly:true})
  try{
    for(const table of ['sessions','rates','challenges'])
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM '+table).get().n,0)
  }finally{database.close()}
  const {call,login,now}=await site(t,{filename:path('restored')})
  await call('admin',undefined,admin.cookie,401)
  const restored=await login(client)
  assert.equal(restored.user.id,buyer.user.id)
  assert.equal(restored.user.expiresAt,now()+60*day)
  const data=await call('admin',undefined,(await login(owner)).cookie)
  assert.equal(data.summary.net,390)
  assert.equal(data.summary.redeemed,1)
  const another=await login(other)
  await call('access/redeem',{code:codes[0]},another.cookie,409)
  await call('access/redeem',{code:codes[1]},another.cookie)
})

test('A failed audit write rolls back payment and entitlement together',async t=>{
  const filename=files(t)('transactions')
  const {call,login}=await site(t,{filename})
  const admin=await login(owner)
  const buyer=await login(client)
  const order=(await call('access/orders',{days:30},buyer.cookie)).orders[0]
  const db=new DatabaseSync(filename)
  try{
    db.exec(`CREATE TRIGGER reject_confirmation BEFORE INSERT ON events
      WHEN NEW.action='confirm' AND NEW.reason IS NULL
      BEGIN SELECT RAISE(ABORT,'failed to write sensitive data'); END`)
    const error=await call('admin/confirm',payment(order.id),admin.cookie,500)
    assert.doesNotMatch(error.error,/sensitive/)
    const session=await call(undefined,undefined,buyer.cookie)
    assert.equal(session.user.pro,false)
    assert.equal(session.orders[0].status,'pending')
    db.exec('DROP TRIGGER reject_confirmation')
    await call('admin/confirm',payment(order.id),admin.cookie)
    assert.equal((await call('admin',undefined,admin.cookie)).summary.net,390)
  }finally{db.close()}
})
