type Stage='visit'|'style'|'usb'|'start'|'printed'|'plans'|'usbError'|'studioUsbError'|'appError'
const sent=new Map<Stage,number>()
export function track(stage:Stage){
  if(import.meta.env.VITE_EDITION==='local'||import.meta.env.VITE_INTERNAL_SIM==='1')return
  const now=Date.now()
  if(now-(sent.get(stage)??0)<30000)return
  sent.set(stage,now)
  // No user content, free text, URLs or browser exception payloads.
  void fetch('/api/access/observe',{method:'POST',body:JSON.stringify({stage}),
    headers:{'Content-Type':'application/json'},keepalive:true,referrerPolicy:'no-referrer'})
    .catch(()=>{})
}
export function monitorClient(){
  if(import.meta.env.VITE_EDITION==='demo'&&new URLSearchParams(location.search).get('account')!=='admin')track('visit')
  window.addEventListener('error',()=>track('appError'))
  window.addEventListener('unhandledrejection',()=>track('appError'))
}
