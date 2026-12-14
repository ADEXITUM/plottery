import Engine from './engine.worker.js?worker'
import type {PlotterCommands} from './desktop'
import type {PlotterStatus} from './bridge'

let audio:AudioContext|undefined
function bell(){
  if(!audio||audio.state!=='running')return
  const tone=audio.createOscillator(),gain=audio.createGain()
  tone.connect(gain).connect(audio.destination)
  gain.gain.value=.12
  gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.45)
  tone.start()
  tone.stop(audio.currentTime+.5)
}

export function webPlotter(publish:(s:PlotterStatus)=>void,problem:(message:string)=>void):PlotterCommands{
  let worker:Worker|undefined,last:PlotterStatus|undefined,offset=0,id=0
  const requests=new Map<number,{resolve:(value:any)=>void;reject:(e:Error)=>void}>()
  function close(reason:string){
    worker?.terminate()
    worker=undefined
    for(const request of requests.values())request.reject(Error(reason))
    requests.clear()
  }
  function fail(message:string){
    close(message)
    if(last){
      last={...last,phase:'error',message,busy:false,port:'',bound:false,checked:false,liftReady:false,reminder:false,paused:false}
      publish(last)
    }
    problem(message)
  }
  async function connect(port:string){
    if(worker)throw Error('Дождитесь отключения плоттера')
    if(port!=='SIM')throw Error('Выберите симулятор')
    if(window.AudioContext){
      audio??=new AudioContext()
      void audio.resume().catch(()=>{})
    }
    const current=worker=new Engine()
    offset=last?.run??0
    const ready=new Promise<void>((resolve,reject)=>{
      requests.set(0,{resolve,reject})
      current.onerror=()=>{if(current===worker)fail('Сбой модуля печати. Проверьте положение ручки и подключитесь заново.')}
      current.onmessage=({data:m})=>{
        if(current!==worker)return
        if(m.fatal)return fail(m.fatal)
        if(m.bell)return bell()
        if(m.ready){requests.delete(0);resolve();return}
        if(m.state){
          const status:PlotterStatus=JSON.parse(m.state)
          status.run+=offset
          last=status
          publish(status)
        }
        const request=requests.get(m.id)
        if(request){
          requests.delete(m.id)
          if(m.error)request.reject(Error(m.error))
          else request.resolve(m.value)
        }
        if(last&&last.run>offset&&!last.busy&&!last.port)close('Соединение закрыто')
      }
    })
    const timer=setTimeout(()=>{if(current===worker)fail('Модуль печати не отвечает')},20000)
    try{await ready}finally{clearTimeout(timer)}
    return call<void>('Connect',port)
  }
  function call<T>(method:keyof PlotterCommands,...args:unknown[]){
    return new Promise<T>((resolve,reject)=>{
      if(!worker)return reject(Error('Подключите плоттер'))
      requests.set(++id,{resolve,reject})
      worker.postMessage({method,args,id})
    })
  }
  return {
    Ports:async()=>[],SavedPlotterPorts:async()=>[],
    Status:async()=>{if(!last)throw Error('Нет статуса плоттера');return last},
    Connect:connect,Manual:r=>call('Manual',r),Park:(edge,depth)=>call('Park',edge,depth),
    ProbePenLift:n=>call('ProbePenLift',n),SavePenLift:n=>call('SavePenLift',n),
    PaperContact:(port,face)=>call('PaperContact',port,face),
    ProbePaperContact:(raw,n)=>call('ProbePaperContact',raw,n),
    SavePaperContact:(port,face,n)=>call('SavePaperContact',port,face,n),
    CheckStart:job=>call('CheckStart',job),
    PrintPageAtSpeed:(job,speed)=>call('PrintPageAtSpeed',job,speed),
    AcknowledgePage:run=>call('AcknowledgePage',run-offset),
    SetPaused:(run,pause)=>call('SetPaused',run-offset,pause),Stop:()=>call('Stop'),
  }
}
