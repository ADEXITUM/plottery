import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {preparePage,verifyPage} from '../src/pilot/prepared.ts'

const page={
  version:2,space:'grid-mm-right-down',device:'BtWriter',clip:{edge:'none',depth:0},
  paper:[[0,0],[210,297]],strokes:[[[24,25],[25,26]]],page:{number:1,total:2,single:true}
}

test('Ready-page bytes retain whitespace, metadata and speed have independent checks',async()=>{
  const raw=JSON.stringify(page,null,2)+'\n'
  const {entry}=await preparePage(raw,'standard','  Страница  ')
  assert.equal(entry.title,'Страница')
  assert.equal(entry.digest,createHash('sha256').update(raw).digest('hex'))
  assert.equal((await verifyPage(entry,raw)).raw,raw)
  await assert.rejects(verifyPage(entry,JSON.stringify(page)))
  await assert.rejects(verifyPage(entry,undefined))
  await assert.rejects(verifyPage({...entry,speed:'fast'},raw))
  await assert.rejects(verifyPage({...entry,total:3},raw))
})

test('Malformed, empty or off-paper jobs cannot be prepared for replay',async()=>{
  for(const alteration of [
    {version:1},{device:'unknown'},{space:'px'},{page:{number:3,total:2}},
    {paper:[[0,0]]},{paper:[]},{strokes:[]},{strokes:[[]]},{strokes:[[[0,0]]]},
    {strokes:[[[25,null]]]},{clip:{edge:'none',depth:-1}},{face:'unknown'}
  ])await assert.rejects(preparePage(JSON.stringify({...page,...alteration}),'standard',''))
})
