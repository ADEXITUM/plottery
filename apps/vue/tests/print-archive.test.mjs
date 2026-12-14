import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createServer} from 'vite'
import {createPinia,setActivePinia} from 'pinia'

globalThis.window=globalThis
globalThis.matchMedia=()=>({matches:false})
const vite=await createServer({
  configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error',
})
after(()=>vite.close())
const {acceptStatus,plotter,jobDigest}=await vite.ssrLoadModule('/src/plotter/controller.ts')
const {usePrintArchive}=await vite.ssrLoadModule('/src/plotter/print-archive.ts')
const {useStudio}=await vite.ssrLoadModule('/src/data/store.ts')

test('a delayed snapshot cannot restart a finished run or rewind a return to parking',()=>{
  const moving={run:2,phase:'print',busy:true,sent:10,acceptedMoves:30,totalMoves:64,returning:false}
  const parking={...moving,returning:true}
  acceptStatus(moving)
  acceptStatus({...moving,acceptedMoves:29})
  assert.equal(plotter.value.acceptedMoves,30)
  acceptStatus({...moving,sent:8})
  assert.equal(plotter.value.sent,10)
  acceptStatus(parking)
  acceptStatus(moving)
  assert.equal(plotter.value,parking)
  const finished={...parking,returning:false,busy:false}
  acceptStatus(finished)
  acceptStatus(parking)
  acceptStatus({...moving,run:1})
  assert.equal(plotter.value,finished)
})

test('only a matching completed page archives the original snapshot, once',async()=>{
  setActivePinia(createPinia())
  const store=useStudio(),entries=[]
  store.saveEntry=async(kind,entry)=>entries.push({kind,entry})
  const {track,series,resetSeries}=usePrintArchive(),raw='{"page": 2, "title": "Май"}'
  const digest=createHash('sha256').update(raw).digest('hex')
  assert.equal(await jobDigest(raw),digest)
  assert.notEqual(await jobDigest(JSON.stringify(JSON.parse(raw))),digest)
  const done={run:10,phase:'print',jobDigest:digest,busy:false,simulated:true,down:false,page:2,pages:3,sent:4,strokes:4}
  plotter.value={...done,run:9}
  done.elapsedSeconds=5
  store.state.document.id='current'
  store.state.document.title='Original'
  await track(raw,'fast')
  store.state.document.title='Another document'
  for(const change of [{run:9},{busy:true},{phase:'stopped'},{phase:'error'},{jobDigest:'other'},{sent:3},{down:true}]){
    plotter.value={...done,...change}
    assert.equal(entries.length,0)
  }
  plotter.value=done
  plotter.value={...done}
  assert.equal(entries.length,1)
  const [{kind,entry}]=entries
  assert.equal(kind,'prints')
  assert.equal(entry.records.document.title,'Original')
  assert.deepEqual([entry.digest,entry.speed,entry.simulated,entry.page,entry.pages],[digest,'fast',true,2,3])
  assert.equal(series.value.seconds,5)
  await track(raw,'fast')
  plotter.value={...done,run:11,page:3,elapsedSeconds:12}
  assert.equal(series.value.seconds,17)
  assert.equal(series.value.count,2)
  resetSeries()
  assert.equal(series.value,undefined)
  await track(raw,'fast')
  plotter.value={...done,run:12,page:3,singlePage:true}
  assert.equal(series.value,undefined)
})
