import {traceImage,type GrayImage,type TraceOptions} from './trace.ts'
import {preparePhoto,silhouette,type ImageMode,type ImageRegion,type CropRect} from './photo.ts'
import type {PenPoint} from '../../data/model'
import {imageScale,type FigureSpace} from '../../rendering/figure-size.ts'
import {traceLabels,crossesBox,type LabelRegion} from './labels.ts'
import {groupStrokes,joinNearby,routeImageStrokes,strokeLength} from '../../rendering/image-strokes.ts'

export type RouteMode='nearby'|'groups'|'single'
export interface TraceRequest {
  space?:FigureSpace
  image:GrayImage
  options:TraceOptions
  region:ImageRegion
  mode:ImageMode
  invert:boolean
  fast:boolean
  gap:number
  labels:LabelRegion[]
  excluded:CropRect[]
  labelLevel:number
  strategy:RouteMode
}

export function tracePhoto(request:TraceRequest){
  const {image,region,mode,invert}=request
  const options={...request.options}
  const labels=mode==='silhouette'?[]:request.labels
  const excluded=mode==='silhouette'?[]:request.excluded
  const dx=region.kind==='crop'?Math.floor(region.rect.x):0
  const dy=region.kind==='crop'?Math.floor(region.rect.y):0
  const prepared=mode==='silhouette'?undefined:preparePhoto(image,region,mode,invert,excluded)
  if(prepared&&labels.length){
    const local=labels.map(b=>({...b,x:b.x-dx,y:b.y-dy}))
    Object.assign(options,traceLabels(prepared,local,mode==='ink'&&invert,request.labelLevel))
  }
  const result=prepared?traceImage(prepared,options):silhouette(region.kind==='outline'?region.points:[])
  const {drawing,offset}=result
  offset[0]+=dx;offset[1]+=dy
  const protect=(line:number[][])=>!!labels.length&&line.some(([x,y])=>labels.some(r=>
    x+offset[0]>=r.x-1&&x+offset[0]<=r.x+r.width+1&&y+offset[1]>=r.y-1&&y+offset[1]<=r.y+r.height+1))
  // Smoothing, hatching and shortcuts must respect holes and concave outlines.
  const outside=(a:PenPoint,b:PenPoint)=>{
    if(!prepared?.visible)return false
    const steps=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])*2))
    for(let i=0;i<=steps;i++){
      const x=Math.round(offset[0]-dx+a[0]+(b[0]-a[0])*i/steps)
      const y=Math.round(offset[1]-dy+a[1]+(b[1]-a[1])*i/steps)
      if(x<0||x>=prepared.width||y<0||y>=prepared.height||!prepared.visible[y*prepared.width+x])return true
    }
    return false
  }
  const hatches=result.hatchCount?drawing.strokes.slice(-result.hatchCount):[]
  const outlines=routeImageStrokes(drawing.strokes.slice(0,drawing.strokes.length-result.hatchCount))
  const nominalScale=request.space?imageScale(drawing,request.space):Math.min(.36,115/drawing.width,68/drawing.height)
  const kept=request.fast?outlines.filter(line=>protect(line)||strokeLength(line)*nominalScale>=.8):outlines
  const printable=kept.length?kept:outlines
  if(printable.length<outlines.length)result.omitted=(result.omitted??0)+outlines.length-printable.length
  const clipped:PenPoint[][]=[]
  for(const line of [...printable,...hatches]){
    let from=0
    for(let i=1;i<line.length;i++)if(outside(line[i-1],line[i])){
      if(i-from>1)clipped.push(line.slice(from,i))
      from=i
    }
    if(line.length-from>1)clipped.push(from?line.slice(from):line)
  }
  if(!clipped.length)throw Error('В выбранной области не осталось штрихов. Проверьте рамки и границы обрезки.')
  const route=routeImageStrokes(clipped)
  const boxes=[...labels,...excluded].map(b=>({...b,x:b.x-offset[0],y:b.y-offset[1]}))
  const blocked=(a:PenPoint,b:PenPoint)=>boxes.some(box=>crossesBox(a,b,box))||outside(a,b)
  const bridges:PenPoint[][]=[]
  const strategy=mode==='silhouette'?'nearby':request.strategy
  if(strategy==='groups')drawing.strokes=groupStrokes(route,protect,blocked,bridges)
  else if(strategy==='single'){
    const free=route.filter(line=>!protect(line))
    const joined=joinNearby(routeImageStrokes(free),Infinity,protect,blocked,Infinity,bridges)
    drawing.strokes=[...joined,...route.filter(protect)]
  }else drawing.strokes=joinNearby(route,request.gap,protect,blocked,1600,bridges)
  result.bridges=bridges
  result.joined=route.length-drawing.strokes.length
  return result
}
