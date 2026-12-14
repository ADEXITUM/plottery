const imageTypes=['image/png','image/jpeg']
const isImage=(file:File)=>imageTypes.includes(file.type)||/\.(png|jpe?g)$/i.test(file.name)

function imageInClipboard(data:DataTransfer) {
  return Array.from(data.files).find(isImage)??Array.from(data.items)
    .find(item=>item.kind==='file'&&imageTypes.includes(item.type))?.getAsFile()??undefined
}

export async function readClipboardImage() {
  try {
    const items=await navigator.clipboard?.read?.()
    for(const item of items??[]){
      const type=imageTypes.find(candidate=>item.types.includes(candidate))
      if(type)return new File([await item.getType(type)],type==='image/png'?'Из буфера.png':'Из буфера.jpg',{type})
    }
  } catch { /* The browser can require a paste event for bitmap data. */ }
  return undefined
}

export function listenForImagePaste(
  target:Document|HTMLElement,allowed:(event:Event)=>boolean,receive:(file:File)=>void,report:(message:string)=>void,
) {
  let revision=0
  async function fallback(expected:number,event:Event) {
    try {
      const image=await readClipboardImage()
      if(image&&revision===expected&&allowed(event))receive(image)
    } catch(error) {
      if(revision===expected&&allowed(event))report(error instanceof Error?error.message:String(error))
    }
  }
  function paste(event:ClipboardEvent) {
    if(event.defaultPrevented||!allowed(event))return
    const current=++revision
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
  target.addEventListener('paste',paste as EventListener)
  return ()=>{
    revision++
    target.removeEventListener('paste',paste as EventListener)
  }
}
