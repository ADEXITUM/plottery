import {computed,onScopeDispose,reactive,ref,shallowRef,watch} from 'vue'
import {upperRightPark} from '../plotter/bed'
import type {PlotterStatus} from '../plotter/protocol'
import {isCurrentStatus,jobDigest} from '../plotter/status'
import {webPlotter} from '../plotter/web'

type Phase='idle'|'preparing'|'ready'|'printing'|'done'|'stopped'|'error'
type Snapshot={raw:string;digest:string;count:number;first:[number,number]}

function matches(s:PlotterStatus,job:Snapshot){
  return !s.busy&&s.simulated&&s.port==='SIM'&&s.bound&&s.liftReady&&!s.down&&s.jobDigest===job.digest&&
    s.singlePage&&s.page===1&&s.pages===1&&!s.turnPage&&s.strokes===job.count
}
function checked(s:PlotterStatus,job:Snapshot){
  return s.phase==='preview'&&s.checked&&matches(s,job)&&s.x===job.first[0]&&s.y===job.first[1]
}
function parked(s:PlotterStatus,job:Snapshot){
  return s.phase==='print'&&matches(s,job)&&s.sent===job.count&&!s.returning&&s.x===upperRightPark.x&&s.y===upperRightPark.y
}

// A separate web bridge keeps the studio's archive, USB recovery flag and document untouched.
export function useSimulation(card:()=>{job?:string}|undefined,bridge=webPlotter){
  const phase=ref<Phase>('idle'),error=ref(''),held=ref(false),changingPause=ref(false)
  const current=shallowRef<PlotterStatus>()
  const status=computed(()=>phase.value==='idle'?undefined:current.value)
  let prepared:Snapshot|undefined,changed=false,connected=false,disposed=false
  let release:ReturnType<typeof setTimeout>,timeout:ReturnType<typeof setTimeout>
  let waiting:{run:number;resolve:(s:PlotterStatus)=>void;reject:(e:Error)=>void}|undefined
  const api=bridge(publish,message=>fail(Error(message)))

  function fail(cause:unknown){
    if(disposed)return
    const problem=cause instanceof Error?cause:Error(String(cause))
    if(waiting)return waiting.reject(problem)
    connected=false
    prepared=undefined
    clearTimeout(release)
    held.value=false
    api.disposeSimulator()
    error.value=problem.message.replace(/\.?$/,'.')+' Подготовьте образец в SIM заново.'
    phase.value='error'
  }
  function monitor(){
    clearTimeout(timeout)
    timeout=setTimeout(()=>waiting?.reject(Error('Симулятор не отвечает.')),25000)
  }
  function publish(s:PlotterStatus){
    if(!isCurrentStatus(current.value,s))return
    current.value=s
    if(s.phase==='error')return fail(Error(s.message))
    if(!waiting||s.run<waiting.run)return
    if(s.run!==waiting.run)return waiting.reject(Error('Изменился номер запуска SIM.'))
    if(!s.busy)waiting.resolve(s)
    else if(s.paused)clearTimeout(timeout)
    else monitor()
  }
  // A reply only accepts the command. Read the terminal snapshot of this exact run.
  function run(command:()=>Promise<void>){
    return new Promise<PlotterStatus>((resolve,reject)=>{
      waiting={run:(current.value?.run??0)+1,resolve,reject}
      monitor()
      command().catch(reject)
    }).finally(()=>{
      clearTimeout(timeout)
      waiting=undefined
    })
  }
  function reset(){
    changed=true
    prepared=undefined
    clearTimeout(release)
    held.value=false
    if(phase.value==='printing'||phase.value==='preparing')return
    phase.value='idle'
    error.value=''
  }
  watch(card,reset,{flush:'sync'})
  onScopeDispose(()=>{
    disposed=true
    clearTimeout(release)
    clearTimeout(timeout)
    waiting?.reject(Error('Проба закрыта.'))
    api.disposeSimulator()
  })

  async function prepare(){
    if(!['idle','stopped','error'].includes(phase.value))return
    const raw=card()?.job
    if(!raw)return
    changed=false
    error.value=''
    phase.value='preparing'
    try{
      const {strokes}=JSON.parse(raw)
      const job:Snapshot={raw,digest:await jobDigest(raw),count:strokes.length,first:strokes[0][0]}
      if(disposed||changed)return
      if(!connected){
        const s=await run(api.connectSimulator)
        if(s.phase!=='connect'||!s.simulated||s.port!=='SIM'||!s.bound||!s.liftReady)
          throw Error('Симулятор не подтвердил подключение.')
        connected=true
      }
      if(disposed||changed)return
      const s=await run(()=>api.CheckStart(raw))
      if(!checked(s,job))throw Error('Начало образца не подтверждено.')
      if(disposed||changed)return
      prepared=job
      phase.value='ready'
      held.value=true
      release=setTimeout(()=>{held.value=false},800)
    }catch(e){fail(e)}
    finally{if(changed)phase.value='idle'}
  }

  async function start(event?:MouseEvent){
    if(!prepared||held.value||(event?.detail??0)>1||!['ready','done'].includes(phase.value))return
    const job=prepared,prior=current.value
    if(card()?.job!==job.raw)return reset()
    if(!prior||!(phase.value==='ready'?checked(prior,job):parked(prior,job)))
      return fail(Error('Состояние симулятора изменилось.'))
    phase.value='printing'
    error.value=''
    try{
      const s=await run(()=>api.PrintPageAtSpeed(job.raw,'standard'))
      error.value=''
      if(s.phase==='stopped'){
        prepared=undefined
        connected=false
        api.disposeSimulator()
        phase.value='stopped'
        return
      }
      if(!parked(s,job))throw Error('Печать всей страницы и парковка не подтверждены.')
      phase.value='done'
      if(s.reminder)void api.AcknowledgePage(s.run).catch(fail)
    }catch(e){fail(e)}
    finally{if(changed)phase.value='idle'}
  }
  const canStop=computed(()=>phase.value==='printing'&&!!status.value?.busy&&status.value.phase==='print')
  const canPause=computed(()=>canStop.value&&!changingPause.value&&!status.value?.returning&&!status.value?.pausePending)
  async function pause(){
    const s=status.value
    if(!s||!canPause.value)return
    changingPause.value=true
    error.value=''
    monitor()
    try{await api.SetPaused(s.run,!s.paused)}
    catch{if(canStop.value)error.value='Не удалось изменить паузу. Повторите попытку или остановите SIM.'}
    finally{changingPause.value=false}
  }
  async function stop(){
    if(!canStop.value)return
    monitor()
    try{await api.Stop()}
    catch{if(canStop.value)error.value='Остановка не подтверждена. Попробуйте ещё раз.'}
  }
  const percent=computed(()=>{
    if(phase.value==='done')return 100
    const s=status.value
    if(phase.value!=='printing'||!s?.busy)return 0
    return Math.min(99,Math.floor(100*(s.totalMoves?s.acceptedMoves/s.totalMoves:s.sent/(s.strokes||1))))
  })
  const title=computed(()=>{
    switch(phase.value){
      case 'idle':return 'Пробная печать'
      case 'preparing':return 'Проверяем лист и начало письма…'
      case 'ready':return 'Проверка пройдена. Перо над первым штрихом'
      case 'done':return 'Образец готов. Парковка подтверждена'
      case 'stopped':return 'Печать остановлена. Новый запуск начнётся с первого штриха'
      case 'error':return 'Сбой симуляции'
    }
    const s=status.value
    if(s?.phase==='stopping')return 'Останавливаем печать…'
    if(s?.paused)return 'На паузе · ручка поднята'
    if(s?.pausePending)return 'Заканчиваем штрих…'
    if(s?.returning)return 'Возврат в парковку'
    return 'Печатаем образец в SIM'
  })
  return reactive({phase,status,error,title,percent,canPause,canStop,held,prepare,start,pause,stop,reset})
}
