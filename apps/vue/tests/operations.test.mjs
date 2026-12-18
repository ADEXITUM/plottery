import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {notifier,telegram,alerts,operations,instrument} from '../server/operations.mjs'
import {probe} from '../server/availability.mjs'
import {day,openDatabase} from '../server/access/db.mjs'
import {initialize} from '../server/access/observation.mjs'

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
  await open().check({disk:true})
  await open().check({disk:true})
  await open().check({disk:true})
  await open().check({disk:false})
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
  const flags=alerts({usbErrors:3,invalidCodes:10,missing:1,delivery:1,internal:1},{start:10,printed:2},{start:20,printed:18})
  assert.ok(Object.values(flags).every(Boolean))
  assert.equal(alerts({},{start:2,printed:0},{start:200,printed:160}).conversion,false)
})
test('Daily report and verified backup, bounded retention, isolated state',async t=>{
  const directory=isolated(t),filename=join(directory,'test.sqlite')
  const db=openDatabase(filename)
  initialize(db)
  try{
    let at=Date.UTC(2026,11,2,9)
    const sent=[]
    const monitor=operations({db,directory,filename,http:instrument(),diskUsage:()=>({bavail:50,blocks:100}),now:()=>at,log:()=>{},send:async message=>sent.push(message)})
    for(let i=0;i<9;i++){
      await Promise.all([monitor.tick(),monitor.tick()])
      await monitor.tick()
      at+=day
    }
    assert.equal(sent.length,9)
    assert.match(sent[0],/2026-12-01/)
    assert.equal(readdirSync(join(directory,'backups')).length,7)
    assert.ok(monitor.metrics().free_disk_ratio>0)
    assert.equal(monitor.metrics().open_incidents,0)
  }finally{db.close()}
})
