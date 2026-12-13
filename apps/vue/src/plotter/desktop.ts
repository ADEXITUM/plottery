import {shallowRef} from 'vue'

interface PlotterStatus {
  port:string; phase:string; message:string; busy:boolean; bound:boolean; down:boolean
  run:number; simulated:boolean; x:number; y:number; page:number; pages:number; face:string; sent:number; strokes:number
  jobDigest:string; checked:boolean; returning:boolean; turnPage:boolean; operationLog:string
  liftReady:boolean; liftTrial:number
}
interface Desktop {
  Ports():Promise<PlotterPort[]>
  SavedPlotterPorts():Promise<string[]>
  TakeBrowserPrint():Promise<string>
  Status():Promise<PlotterStatus>
  Connect(port:string,settingsPort:string):Promise<void>
  Manual(request:string):Promise<void>
  ProbePenLift(lift:number):Promise<void>
  SavePenLift(lift:number):Promise<void>
  PaperContact(port:string,face:string):Promise<number>
  SavePaperContact(port:string,face:string,distance:number):Promise<void>
  ProbePaperContact(probe:string,distance:number):Promise<void>
  Park(edge:string,depth:number):Promise<void>
  CheckStart(job:string):Promise<void>
  PrintPageAtSpeed(job:string,speed:'standard'|'fast'):Promise<void>
  Stop():Promise<void>
  SaveFile(name:string,base64:string):Promise<boolean>
  ClipboardImage?():Promise<{name:string;type:string;data:string}|null>
}
export interface PlotterPort {name:string;usb:boolean;ch340:boolean}
declare global {interface Window {
  go?:{main?:{Desktop?:Desktop}}
  runtime?:{EventsOn(name:'plotter:status',callback:(status:PlotterStatus)=>void):()=>void;EventsOn(name:'plotter:browser-print',callback:()=>void):()=>void}
}}
export const desktop=window.go?.main?.Desktop
export const plotter=shallowRef<PlotterStatus>()
export const bridgeError=shallowRef('')
export const dismissedPlotterRun=shallowRef<number>()

// Go hashes the UTF-8 bytes of the request, including field order and whitespace.
export async function jobDigest(raw:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}

// A requested snapshot and a pushed event can cross on the WebView bridge.
export function acceptStatus(next:PlotterStatus) {
  const last=plotter.value
  if(last){
    if(next.run<last.run)return
    if(next.run===last.run){
      if(!last.busy&&next.busy)return
      if(last.phase==='stopping'&&next.busy&&next.phase!=='stopping')return
      if(last.phase==='error'&&!last.port&&next.port)return
      if(next.busy&&next.phase==='print'&&next.sent<last.sent)return
      if(next.busy&&next.phase==='print'&&last.returning&&!next.returning)return
    }
  }
  plotter.value=next
}
export function observePlotter() {
  if(!desktop)return ()=>{}
  const off=window.runtime!.EventsOn('plotter:status',s=>{acceptStatus(s);bridgeError.value=''})
  void desktop.Status().then(acceptStatus).catch(e=>{bridgeError.value=String(e)})
  return off
}

