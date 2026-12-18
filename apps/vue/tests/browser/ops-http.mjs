import test from 'node:test'
import {request} from 'node:http'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {startPilot} from '../../server/pilot.mjs'
import {openDatabase} from '../../server/access/db.mjs'
function isolated(t){
  const dir=mkdtempSync(join(tmpdir(),'plottery-ops-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}
test('Health, internal metrics, request id correlation and redaction',async t=>{
  const directory=isolated(t),logs=[]
  const {url,close}=await startPilot({filename:join(directory,'db.sqlite'),sendCode:async()=>{},log:r=>logs.push(r),monitor:{directory}})
  try{
    const origin=new URL(url).origin
    assert.equal((await (await fetch(url+'healthz')).json()).ok,true)
    const answer=await fetch(url+'api/access/request?text=PRIVATE',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({email:'secret@example.test'})})
    assert.equal(answer.status,200)
    const id=answer.headers.get('X-Request-Id')
    assert.ok(logs.some(l=>l.id===id))
    assert.doesNotMatch(JSON.stringify(logs),/PRIVATE|secret|example.test/)
    const metrics=await (await fetch(url+'internal/metrics')).text()
    assert.match(metrics,/plottery_requests_total 2/)
    assert.match(metrics,/plottery_last_backup_day_seconds [1-9]/)
    assert.equal((await fetch(url+'internal/metrics',{headers:{origin}})).status,404)
    const copy=openDatabase(join(directory,'db.sqlite'))
    try{assert.equal(copy.prepare('SELECT id FROM events WHERE action=?').get('request').id,id)}
    finally{copy.close()}
  }finally{await close()}
})

test('Local TLS entrance accepts only its fixed host and origin, sets Secure cookies',async t=>{
  const directory=isolated(t)
  let code
  const {port,close}=await startPilot({filename:join(directory,'db.sqlite'),httpsLocal:true,sendCode:async v=>code=v.code})
  const email='user@example.test'
  function post(path,body,origin='https://localhost:8443'){
    return new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,path:'/api/access/'+path,method:'POST',
        headers:{Host:'localhost:8443',Origin:origin,'Content-Type':'application/json'}},response=>{
        response.resume()
        resolve(response)
      })
      req.on('error',reject)
      req.end(JSON.stringify(body))
    })
  }
  try{
    assert.equal((await post('request',{email},'https://localhost:8444')).statusCode,403)
    assert.equal((await post('request',{email})).statusCode,200)
    const reply=await post('verify',{email,code})
    assert.equal(reply.statusCode,200)
    assert.match(reply.headers['set-cookie'][0],/; Secure/)
  }finally{await close()}
})
