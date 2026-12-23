import {openSerial,writeSerial,readPort,closeSerial} from './serial.js'
import Engine from './engine.worker.js?worker'
import {serial,usbSupported} from './usb-support'
export {usbSupported}
import type {PlotterCommands,PlotterStatus} from './protocol'

interface SerialSession {
  port:unknown
  worker:Worker
  release:()=>void
  closed:boolean
  moving:boolean
  lastActivity:number
  opening?:Promise<void>
}
async function claimPort(){
  if(!usbSupported())throw Error('Нужен Chrome или Edge на компьютере и защищённое соединение.')
  let port:unknown
  try{port=await serial()!.requestPort()}
  catch(e){throw Error(e instanceof DOMException&&e.name==='NotFoundError'?'Выбор порта отменён.':'Нет разрешения на USB. Проверьте настройки браузера.')}
  return new Promise<{port:unknown;release:()=>void}>((resolve,reject)=>{
    void navigator.locks.request('plottery-usb',{ifAvailable:true},lock=>{
      if(!lock)throw Error('Плоттер занят другой вкладкой. Завершите сеанс в ней.')
      return new Promise<void>(release=>resolve({port,release}))
    }).catch(reject)
  })
}

export const usbMarker='plottery.usb-interrupted'
const unsafe='Остановка не подтверждена. Проверьте плоттер и заново подключите его.'
function markMotion(active:boolean,interrupted:string){
  try{
    if(active)sessionStorage.setItem(interrupted,'1')
    else sessionStorage.removeItem(interrupted)
  }catch{ /* Storage failure must never prevent Stop. */ }
}
export function previousInterruption(interrupted=usbMarker){
  try{
    if(sessionStorage.getItem(interrupted)){
      markMotion(false,interrupted)
      return 'Предыдущая передача была прервана. '+unsafe
    }
  }catch{ /* No reload marker in this profile. */ }
  return ''
}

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

export function webPlotter(publish:(s:PlotterStatus)=>void,problem:(message:string)=>void,interrupted=usbMarker):PlotterCommands & {disposeSimulator():void;disconnectForUpdate():Promise<void>}{
  let worker:Worker|undefined,last:PlotterStatus|undefined,offset=0,id=0
  let usb:SerialSession|undefined,connecting=false
  let released=Promise.resolve(true)
  let onClosed:(()=>void)|undefined
  function beforeUnload(e:BeforeUnloadEvent){
    if(usb?.moving){e.preventDefault();e.returnValue=true}
  }
  function leave(){
    if(usb)fail('Вкладка закрыта или приостановлена. '+unsafe)
  }
  const requests=new Map<number,{resolve:(value:any)=>void;reject:(e:Error)=>void}>()
  function close(reason:string){
    window.removeEventListener('beforeunload',beforeUnload)
    window.removeEventListener('pagehide',leave)
    document.removeEventListener('freeze',leave)
    if(usb){
      const session=usb
      usb=undefined
      session.closed=true
      released=closeSerial(session).then(closed=>{
        if(closed)session.release()
        else problem('Закрытие USB не подтверждено. Проверьте плоттер и закройте вкладку.')
        return closed
      })
    }
    worker?.terminate()
    worker=undefined
    for(const request of requests.values())request.reject(Error(reason))
    requests.clear()
    onClosed?.()
  }
  function fail(message:string){
    close(message)
    if(last){
      last={...last,phase:'error',message,busy:false,port:'',bound:false,checked:false,liftReady:false,candidate:false,circleReady:false,circleDone:false,reminder:false,paused:false}
      publish(last)
    }
    problem(message)
  }
  async function connect(port:string,width=0,height=0){
    if(worker||connecting)throw Error('Дождитесь отключения плоттера')
    connecting=true
    try{await start(port,width,height)}finally{connecting=false}
  }
  async function start(port:string,width:number,height:number){
    if(window.AudioContext){
      audio??=new AudioContext()
      void audio.resume().catch(()=>{})
    }
    const claimed=port==='SIM'?undefined:await claimPort()
    try{worker=new Engine()}catch(e){claimed?.release();throw e}
    const current=worker
    if(claimed){
      usb={...claimed,worker:current,closed:false,moving:false,lastActivity:Date.now()}
      window.addEventListener('beforeunload',beforeUnload)
      window.addEventListener('pagehide',leave)
      document.addEventListener('freeze',leave)
    }
    offset=last?.run??0
    const ready=new Promise<void>((resolve,reject)=>{
      requests.set(0,{resolve,reject})
      current.onerror=()=>{if(current===worker)fail(usb?'Сбой модуля печати. Проверьте положение ручки и подключитесь заново.':'Сбой модуля симулятора.')}
      current.onmessage=({data:m})=>{
        if(current!==worker)return
        if(usb){
          // Check before handling a queued write or terminal status after sleep.
          const now=Date.now()
          if(usb.moving&&now-usb.lastActivity>12000)return fail('Прервалась передача USB. '+unsafe)
          usb.lastActivity=now
        }
        if(m.fatal)return fail(m.fatal)
        if(usb&&typeof m.write==='string'){
          const session=usb
          void writeSerial(session,m.write,(reason:string)=>{if(session===usb)fail(reason+' '+unsafe)})
          return
        }
        if(m.bell)return bell()
        if(m.ready){requests.delete(0);resolve();return}
        if(m.state){
          const status:PlotterStatus=JSON.parse(m.state)
          status.run+=offset
          if(usb){
            const moving=status.busy&&['lift','circle','align','park','preview','print','mount','detach','hover','contact','stopping'].includes(status.phase)
            if(usb.moving!==moving)markMotion(moving,interrupted)
            usb.moving=moving
          }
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
    if(usb){
      const session=usb
      session.opening=openSerial(session)
      try{await session.opening}catch(e){
        if(session!==usb)return
        close('USB недоступен')
        throw Error('Не удалось открыть порт. Проверьте кабель и закройте другие программы. '+String(e))
      }
      if(session!==usb)return
      void readPort(session,(reason:string)=>{if(session===usb)fail(reason+' '+unsafe)})
    }
    return call<void>('Connect',port,width,height)
  }
  function call<T>(method:'Connect'|Exclude<keyof PlotterCommands,'connectUSB'|'connectSimulator'|'Status'>,...args:unknown[]){
    return new Promise<T>((resolve,reject)=>{
      if(!worker)return reject(Error('Подключите плоттер'))
      if(usb&&((method==='Manual'&&args[0]==='{"action":"circle"}')||['ProbePenLift','ApproachMark','Park','FitPen','PreparePaperContact','ProbePaperContact','CheckStart','PrintPageAtSpeed','PrintSpread'].includes(method))){
        usb.moving=true
        usb.lastActivity=Date.now()
        markMotion(true,interrupted)
      }
      requests.set(++id,{resolve,reject})
      worker.postMessage({method,args,id})
    })
  }
  return {
    async disconnectForUpdate(){
      if(connecting||requests.size||last?.busy||usb?.moving)throw Error('Дождитесь завершения операции плоттера.')
      if(last?.port){
        // Manual can acknowledge before the final status releases the Worker.
        const closed=new Promise<void>(resolve=>{onClosed=resolve})
        let timer:ReturnType<typeof setTimeout>|undefined
        try{
          await Promise.race([
            Promise.all([call('Manual','{"action":"close"}'),closed]),
            new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error('Плоттер не ответил. Проверьте подключение в мастере печати.')),5000)}),
          ])
        }finally{clearTimeout(timer);onClosed=undefined}
        if(worker||last?.port||last?.phase==='error')throw Error('Не удалось отключить плоттер. Проверьте подключение в мастере печати.')
      }
      if(!await released)throw Error('Закрытие USB не подтверждено. Проверьте плоттер и закройте вкладку.')
    },
    disposeSimulator(){if(worker&&!usb)close('Симулятор закрыт')},
    Status:async()=>{if(!last)throw Error('Нет статуса плоттера');return last},
    connectSimulator:()=>connect('SIM'),connectUSB:(w,h)=>connect('Web Serial',w,h),Manual:r=>call('Manual',r),Park:(edge,depth)=>call('Park',edge,depth),
    ProbePenLift:n=>call('ProbePenLift',n),SavePenLift:n=>call('SavePenLift',n),
    PaperContact:(port,face)=>call('PaperContact',port,face),
    ApproachMark:(edge,depth)=>call('ApproachMark',edge,depth),
    FitPen:(raw,step)=>call('FitPen',raw,step),
    PreparePaperContact:raw=>call('PreparePaperContact',raw),
    ProbePaperContact:(raw,n)=>call('ProbePaperContact',raw,n),
    SavePaperContact:(port,face,n)=>call('SavePaperContact',port,face,n),
    CheckStart:job=>call('CheckStart',job),
    PrintSpread:(left,right,speed)=>call('PrintSpread',left,right,speed),
    PrintPageAtSpeed:(job,speed)=>call('PrintPageAtSpeed',job,speed),
    AcknowledgePage:run=>call('AcknowledgePage',run-offset),
    SetPaused:(run,pause)=>call('SetPaused',run-offset,pause),Stop:()=>call('Stop'),
  }
}
