import test from 'node:test'
import assert from 'node:assert/strict'
import {inventory,removeModels,clearModels,needed,hasFiles} from '../public/speech/models.js'

test('Cache removal preserves shared runtimes, partial downloads and other model families',async t=>{
  const keys=new Set(),requested=[]
  const cache={keys:async()=>[...keys].map(url=>({url})),delete:async url=>{requested.push(url);return keys.delete(url)}}
  globalThis.caches={open:async()=>cache}
  t.after(()=>delete globalThis.caches)
  async function manifest(id){
    requested.length=0
    await removeModels([id])
    return requested.slice()
  }
  const small=await manifest('small'),base=await manifest('base'),qwen=await manifest('qwen')
  const add=urls=>urls.forEach(url=>keys.add(url))
  assert.ok(qwen.length>=19)
  add(small)
  assert.equal(await needed('small'),0)
  const partial=(await inventory()).find(row=>row.id==='base')
  assert.equal(partial.installed,false)
  assert.ok(partial.remaining>0&&partial.remaining<partial.total)
  add(base)
  add(qwen)
  await removeModels(['small'])
  assert.equal(await needed('base'),0)
  assert.equal(await needed('qwen'),0)
  assert.equal(await hasFiles(),true)
  await clearModels()
  assert.equal(await hasFiles(),false)
  assert.deepEqual(keys,new Set(qwen))
  keys.delete(qwen.at(-1))
  const remaining=await needed('qwen')
  assert.ok(remaining>0&&remaining<=32*1024*1024)
  await removeModels(['qwen'])
  assert.equal(keys.size,0)
})
