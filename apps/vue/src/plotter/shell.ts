import type {Desktop, PlotterStatus} from './bridge'


declare global {interface Window {
  go?:{main?:{Desktop?:Desktop}}
  runtime?:{EventsOn(name:'plotter:status',callback:(status:PlotterStatus)=>void):()=>void;EventsOn(name:'plotter:browser-print',callback:()=>void):()=>void}
}}
export const desktop=window.go?.main?.Desktop

export function observeInbox(receive:()=>void){
  if(!desktop)return ()=>{}
  const off=window.runtime!.EventsOn('plotter:browser-print',receive)
  receive()
  return off
}

export function observeDesktopStatus(receive:(status:PlotterStatus)=>void){
  return window.runtime!.EventsOn('plotter:status',receive)
}
