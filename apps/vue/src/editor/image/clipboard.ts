import {desktop} from '../../plotter/desktop'

const imageTypes=['image/png','image/jpeg']
const isImage=(file:File)=>imageTypes.includes(file.type)||/\.(png|jpe?g)$/i.test(file.name)

function imageInClipboard(data:DataTransfer) {
  return Array.from(data.files).find(isImage)??Array.from(data.items)
    .find(item=>item.kind==='file'&&imageTypes.includes(item.type))?.getAsFile()??undefined
}

async function nativeImage() {
  const image=await desktop?.ClipboardImage?.()
  if(!image)return undefined
  const data=Uint8Array.from(atob(image.data),char=>char.charCodeAt(0))
  return new File([data],image.name,{type:image.type})
}

export async function readClipboardImage() {
  const file=await nativeImage()
  if(file)return file
  try {
    const items=await navigator.clipboard?.read?.()
    for(const item of items??[]){
      const type=imageTypes.find(candidate=>item.types.includes(candidate))
      if(type)return new File([await item.getType(type)],type==='image/png'?'Из буфера.png':'Из буфера.jpg',{type})
    }
  } catch { /* WebView can require the native paste event for bitmap data. */ }
  return undefined
}

export function listenForImagePaste(
  target:Document|HTMLElement,allowed:(event:Event)=>boolean,receive:(file:File)=>void,report:(message:string)=>void,
) {
  let timer:ReturnType<typeof setTimeout>|undefined,revision=0
  async function fallback(expected:number,event:Event) {
    try {
      const image=await nativeImage()
      if(image&&revision===expected&&allowed(event))receive(image)
    } catch(error) {
      if(revision===expected&&allowed(event))report(error instanceof Error?error.message:String(error))
    }
  }
  function paste(event:ClipboardEvent) {
    if(event.defaultPrevented||!allowed(event))return
    const current=++revision
    clearTimeout(timer)
    const data=event.clipboardData
    if(!data){void fallback(current,event);return}
    const file=imageInClipboard(data)
    if(file){
      event.preventDefault()
      receive(file)
    } else if(!data.types.includes('text/plain')&&!data.types.includes('text/html')) {
      void fallback(current,event)
    }
  }
  function key(event:KeyboardEvent) {
    if(event.repeat||event.defaultPrevented||!allowed(event)||!(event.ctrlKey||event.metaKey)||
      event.altKey||(event.code!=='KeyV'&&event.key.toLowerCase()!=='v')||!desktop?.ClipboardImage)return
    clearTimeout(timer)
    const current=++revision
    timer=setTimeout(()=>void fallback(current,event),120)
  }
  target.addEventListener('paste',paste as EventListener)
  target.addEventListener('keydown',key as EventListener)
  return ()=>{
    revision++;clearTimeout(timer)
    target.removeEventListener('paste',paste as EventListener)
    target.removeEventListener('keydown',key as EventListener)
  }
}
