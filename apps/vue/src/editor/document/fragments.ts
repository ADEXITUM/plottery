import type {TracedDrawing,SourceFragment,DocumentBlock} from '../../data/model'
import {traceImage,initialThreshold,maxSide} from '../image/trace'
import {parseLecture,type Lecture} from '../lecture'
import {canvas,type Rect,type Region} from './reader'
import {toDiagram,type Draft} from './diagram-review'

export interface Fragment {
  source:SourceFragment
  value:string
  drawing?:TracedDrawing
  diagram?:Draft
  formatted?:boolean
}
export function capture(original:HTMLCanvasElement,area:Rect,scale:number,limit=maxSide){
  const k=Math.min(limit/Math.max(area.w,area.h),scale)
  const ctx=canvas(area.w*k,area.h*k)
  ctx.drawImage(original,area.x*scale,area.y*scale,area.w*scale,area.h*scale,0,0,ctx.canvas.width,ctx.canvas.height)
  return ctx.canvas
}
export function trace(image:HTMLCanvasElement,region?:Region,threshold?:number):TracedDrawing{
  if(region?.lines&&threshold===undefined){
    const {x,y,w,h,lines}=region
    return {source:'image',width:w+2,height:h+2,strokes:lines.map(l=>l.map(([a,b])=>[a-x+1,b-y+1]))}
  }
  const {width,height}=image
  const data=image.getContext('2d')!.getImageData(0,0,width,height).data
  const gray=new Uint8Array(width*height)
  for(let i=0;i<gray.length;i++)gray[i]=(data[i*4]+data[i*4+1]*2+data[i*4+2])/4
  return traceImage({width,height,gray},{threshold:threshold??initialThreshold(gray),clean:true,smooth:true,simplifyDense:true}).drawing
}
export function assemble(queue:Fragment[]):Lecture{
  const blocks:DocumentBlock[]=[],parts:string[]=[]
  let after=0
  for(const {drawing,value,formatted,diagram} of queue){
    if(diagram)blocks.push(toDiagram(diagram,after))
    else if(drawing)blocks.push({id:crypto.randomUUID(),after,kind:'sketch',drawing})
    if(!value.trim())continue
    const parsed=formatted?parseLecture(value):{text:value,blocks:[]}
    for(const b of parsed.blocks)blocks.push({...b,after:after+(b.after??0)})
    if(parsed.text.trim()){
      parts.push(parsed.text.trim())
      after+=parsed.text.split('\n').filter(p=>p.trim()).length
    }
  }
  if(!parts.length&&!blocks.length)throw Error('Выберите текст или область страницы.')
  return {text:parts.join('\n'),blocks,sources:queue.map(item=>item.source)}
}
