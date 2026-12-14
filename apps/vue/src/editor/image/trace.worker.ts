import {traceImage,type GrayImage,type TraceOptions} from './trace'
import {preparePhoto,silhouette,type ImageMode,type ImageRegion} from './photo'
import type {PenPoint} from '../../data/model'
import {traceLabels,crossesBox,type LabelRegion} from './labels'
import {groupStrokes,joinNearby,routeImageStrokes,strokeLength} from '../../rendering/image-strokes'

export type RouteMode='nearby'|'groups'|'single'
self.onmessage=(event:MessageEvent<{image:GrayImage;options:TraceOptions;region:ImageRegion;mode:ImageMode;invert:boolean;fast:boolean;gap:number;labels:LabelRegion[];labelLevel:number;strategy:RouteMode}>)=>{
  try {
    const {image,options,region,mode,invert}=event.data
    const labels=mode==='ink'&&region.kind==='all'?event.data.labels:[]
    const prepared=mode==='silhouette'?undefined:preparePhoto(image,region,mode,invert)
    if(prepared&&labels?.length)Object.assign(options,traceLabels(prepared,labels,invert,event.data.labelLevel))
    const result=prepared?traceImage(prepared,options):silhouette(region.kind==='outline'?region.points:[])
    const {drawing,offset}=result
    const protect=(line:number[][])=>!!labels?.length&&line.some(([x,y])=>labels.some(r=>
      x+offset[0]>=r.x-1&&x+offset[0]<=r.x+r.width+1&&y+offset[1]>=r.y-1&&y+offset[1]<=r.y+r.height+1))
    const hatches=result.hatchCount?drawing.strokes.slice(-result.hatchCount):[]
    const outlines=routeImageStrokes(drawing.strokes.slice(0,drawing.strokes.length-result.hatchCount))
    const nominalScale=Math.min(.36,115/drawing.width,68/drawing.height)
    const kept=event.data.fast?outlines.filter(line=>protect(line)||strokeLength(line)*nominalScale>=.8):outlines
    const printable=kept.length?kept:outlines
    if(printable.length<outlines.length)result.omitted=(result.omitted??0)+outlines.length-printable.length
    const route=routeImageStrokes([...printable,...hatches])
    const boxes=labels.map(b=>({...b,x:b.x-offset[0],y:b.y-offset[1]}))
    const blocked=(a:PenPoint,b:PenPoint)=>boxes.some(box=>crossesBox(a,b,box))
    const bridges:PenPoint[][]=[]
    const strategy=mode==='silhouette'?'nearby':event.data.strategy
    if(strategy==='groups')drawing.strokes=groupStrokes(route,protect,blocked,bridges)
    else if(strategy==='single'){
      const free=route.filter(line=>!protect(line))
      const joined=joinNearby(routeImageStrokes(free),Infinity,protect,blocked,Infinity,bridges)
      drawing.strokes=[...joined,...route.filter(protect)]
    }else drawing.strokes=joinNearby(route,event.data.gap,protect,blocked,1600,bridges)
    result.bridges=bridges
    result.joined=route.length-drawing.strokes.length
    self.postMessage(result)
  }
  catch(error) {
    let message=error instanceof Error?error.message:'Не удалось выделить штрихи.'
    if(event.data.mode==='edges'){
      if(/весь фон|слишком много/i.test(message))message='Слишком много деталей. Уменьшите детализацию или обрежьте фото.'
      else if(/штрихов не видно/i.test(message))message='Границы не видны. Увеличьте детализацию.'
    }
    self.postMessage({error:message})
  }
}
