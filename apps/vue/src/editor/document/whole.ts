import type {Reader,Region} from './reader'
import {capture,trace,type Fragment} from './fragments'
import type {SourceFragment} from '../../data/model'

export interface Material {
  name:string;text:string;images:Fragment[];sources:SourceFragment[];skipped:number[];extra:number
}

export async function readWhole(reader:Reader,file:string,fileId:string|undefined,signal:AbortSignal,
  progress:(page:number,total:number)=>void,selected:Fragment[]=[],textOnly=false):Promise<Material>{
  const sources:SourceFragment[]=[],skipped:number[]=[]
  const images=selected.filter(s=>s.drawing)
  const manual=images.length>0
  let extra=0
  for(let index=0;index<reader.count;index++){
    signal.throwIfAborted()
    const page=index+1
    progress(page,reader.count)
    await new Promise(resolve=>setTimeout(resolve,0))
    const sheet=await reader.page(index)
    signal.throwIfAborted()
    const text=sheet.regions.map(r=>r.text?.trim()).filter(Boolean).join('\n')
    if(text)sources.push({file,fileId,page,text})
    else skipped.push(page)
    if(manual||textOnly)continue
    const eligible=(r:Region)=>r.kind==='image'&&r.w*r.h>sheet.width*sheet.height*.012&&r.w*r.h<sheet.width*sheet.height*.8
    const regions=sheet.regions.filter(eligible)
    if(!regions.length)continue
    // Limit eager tracing. Authors can select other drawings explicitly in the viewer.
    if(images.length>=8){extra+=regions.length;continue}
    const bitmap=await sheet.render(1200)
    for(const r of regions){
      signal.throwIfAborted()
      if(images.length>=8){extra++;continue}
      try{
        const image=capture(bitmap,r,bitmap.width/sheet.width,800)
        const drawing=trace(image,r)
        if(!drawing.strokes.length){extra++;continue}
        const area={kind:'image' as const,x:r.x/sheet.width,y:r.y/sheet.height,w:r.w/sheet.width,h:r.h/sheet.height}
        images.push({source:{file,fileId,page,area,image:image.toDataURL()},drawing,value:''})
      }catch{extra++}
    }
  }
  signal.throwIfAborted()
  if(!sources.length)throw Error('В файле нет текстового слоя. Выберите «PDF и Word» → «Скан в текст» и обведите нужные строки.')
  return {name:file,text:sources.map(s=>s.text).join('\n'),sources,images,skipped,extra}
}
