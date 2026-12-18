import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createServer} from 'vite'
import {effectScope,shallowRef} from 'vue'

const vite=await createServer({
  configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]},logLevel:'error',
})
after(()=>vite.close())
const {useSimulation}=await vite.ssrLoadModule('/src/sample/simulation.ts')
const raw='{"strokes": [[[80,70],[81,71]],[[85,76],[81,70]]]}'
const hash=createHash('sha256').update(raw).digest('hex')

function session(t){
  t.mock.timers.enable({apis:['setTimeout']})
  const scope=effectScope(),card=shallowRef({job:raw}),prints=[],signals=[],previews=[]
  t.after(()=>scope.stop())
  let state={run:0},post,fail
  function emit(change){post(state={...state,...change})}
  function next(phase,change){emit({run:state.run+1,phase,busy:false,...change})}
  const api={
    async connectSimulator(){
      state={run:state.run}
      next('connect',{port:'SIM',simulated:true,bound:true,liftReady:true})
    },
    async CheckStart(job){
      previews.push(job)
      next('preview',{checked:true,page:1,pages:1,singlePage:true,jobDigest:hash,x:80,y:70,strokes:2})
    },
    async PrintPageAtSpeed(job){
      prints.push(job)
      next('print',{busy:true,checked:false,sent:0,totalMoves:10,acceptedMoves:0})
    },
    async AcknowledgePage(run){signals.push(run)},
    async SetPaused(run,paused){assert.equal(run,state.run);emit({paused})},
    async Stop(){emit({phase:'stopping'})},
    disposeSimulator(){},
  }
  const sim=scope.run(()=>useSimulation(()=>card.value,(publish,problem)=>{post=publish;fail=problem;return api}))
  async function ready(){
    await sim.prepare()
    assert.equal(sim.phase,'ready')
    t.mock.timers.tick(800)
  }
  function finish(change){emit({busy:false,x:200,y:30,sent:2,returning:false,reminder:true,...change})}
  return {sim,ready,card,previews,prints,signals,emit,finish,post,fail,api}
}

test('the checked bytes can only start explicitly, and any style edit invalidates the snapshot',async t=>{
  const {sim,ready,card,previews,prints}=session(t)
  await sim.prepare()
  await sim.start()
  t.mock.timers.tick(800)
  await sim.start({detail:2})
  assert.deepEqual(previews,[raw])
  assert.deepEqual(prints,[])
  card.value={job:raw}
  assert.equal(sim.phase,'idle')
  await sim.start()
  await ready()
  card.value=undefined
  await sim.start()
  assert.deepEqual(prints,[])
})

test('an edit during preparation or a lost start position invalidates the check',async t=>{
  const {sim,ready,api,card,prints,emit}=session(t)
  const check=api.CheckStart
  api.CheckStart=async job=>{
    card.value={job}
    await check(job)
  }
  await sim.prepare()
  assert.equal(sim.phase,'idle')
  api.CheckStart=check
  await ready()
  emit({checked:false})
  await sim.start()
  assert.equal(sim.phase,'error')
  assert.deepEqual(prints,[])
})

test('rejected check, wrong digest, incorrect position or non-SIM connection prevent printing',async t=>{
  const {sim,api,prints,emit}=session(t)
  const check=api.CheckStart
  for(const change of [{jobDigest:'other'},{checked:false},{x:70},{singlePage:false},{port:'Web Serial'}]){
    api.CheckStart=async()=>emit({phase:'preview',run:sim.status.run+1,jobDigest:hash,x:80,y:70,
      page:1,pages:1,strokes:2,checked:true,singlePage:true,...change})
    await sim.prepare()
    assert.equal(sim.phase,'error')
    await sim.start()
  }
  api.CheckStart=async()=>{throw Error('Плохая геометрия.')}
  await sim.prepare()
  assert.match(sim.error,/Плохая геометрия.*заново/)
  api.CheckStart=check
  await sim.prepare()
  assert.equal(sim.phase,'ready')
  assert.deepEqual(prints,[])
})

test('pause, complete after parking, replay the same bytes, stop without automatic restart',async t=>{
  const {sim,ready,emit,finish,post,prints,signals}=session(t)
  await ready()
  const first=sim.start()
  await sim.start()
  assert.equal(sim.phase,'printing')
  await sim.pause()
  assert.equal(sim.status.paused,true)
  t.mock.timers.tick(60000)
  await sim.pause()
  assert.equal(sim.status.paused,false)
  emit({sent:2,returning:true,acceptedMoves:10})
  post({...sim.status,returning:false,sent:0})
  assert.equal(sim.percent,99)
  assert.equal(sim.canPause,false)
  assert.equal(sim.phase,'printing')
  finish()
  await first
  assert.equal(sim.phase,'done')
  assert.equal(sim.percent,100)
  assert.deepEqual(signals,[3])
  const repeat=sim.start()
  assert.deepEqual(prints,[raw,raw])
  await sim.stop()
  assert.equal(sim.phase,'printing')
  emit({busy:false,phase:'stopped'})
  await repeat
  assert.equal(sim.phase,'stopped')
  assert.deepEqual(signals,[3])
  await sim.start()
  assert.deepEqual(prints,[raw,raw])
})

test('missing strokes, wrong run, stale hash or incomplete return never count as a printed sample',async t=>{
  const {sim,ready,finish,signals}=session(t)
  for(const change of [{sent:1},{run:42},{jobDigest:'old'},{down:true},{returning:true},{y:31}]){
    await ready()
    const pending=sim.start()
    finish(change)
    await pending
    assert.equal(sim.phase,'error')
    assert.match(sim.error,/заново/)
  }
  assert.deepEqual(signals,[])
})

test('worker loss and timeout offer an explicit retry, failed pause keeps Stop available',async t=>{
  const {sim,ready,fail,prints,api}=session(t)
  await sim.prepare()
  t.mock.timers.tick(400)
  fail('Сбой до запуска.')
  await sim.prepare()
  t.mock.timers.tick(400)
  assert.ok(sim.held)
  t.mock.timers.tick(400)
  const first=sim.start()
  api.SetPaused=async()=>{throw Error('out of date')}
  await sim.pause()
  assert.ok(sim.error)
  assert.equal(sim.canStop,true)
  fail('Сбой модуля печати.')
  await first
  assert.equal(sim.phase,'error')
  assert.match(sim.error,/Сбой модуля печати.*заново/)
  await ready()
  const second=sim.start()
  t.mock.timers.tick(25000)
  await second
  assert.equal(sim.phase,'error')
  assert.match(sim.error,/не отвечает/)
  assert.deepEqual(prints,[raw,raw])
})
