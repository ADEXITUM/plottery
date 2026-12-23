import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {notifier,telegram} from './operations.mjs'
import {probe} from './availability.mjs'

function isolated(t){
  const dir=mkdtempSync(join(tmpdir(),'plottery-ops-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
  return dir
}
test('Alerts deduplicate across restarts, recover and retry failed delivery without secrets',async t=>{
  const dir=isolated(t),sent=[],logs=[]
  let failed=true
  const deliver=telegram('test-token','test-chat',async(url,options)=>{
    if(failed){failed=false;throw Error(url)}
    sent.push(JSON.parse(options.body).text)
    return Response.json({ok:true})
  })
  const open=()=>notifier(dir,deliver,r=>logs.push(r))
  await open().check({unavailable:true})
  await open().check({unavailable:true})
  await open().check({unavailable:true})
  await open().check({unavailable:false})
  assert.equal(sent.length,2)
  assert.match(sent[1],/Восстановлено/)
  assert.doesNotMatch(JSON.stringify(logs),/test-token|test-chat/)
  let available=false
  const check=probe('https://example.test',open(),async()=>Response.json({ok:available}))
  await check();await check()
  assert.equal(sent.length,2)
  await check();await check()
  available=true;await check()
  assert.equal(sent.length,4)
})
