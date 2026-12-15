import {imageScale,type FigureSpace} from '../../rendering/figure-size.ts'
import {strokeLength} from '../../rendering/image-strokes.ts'
import {estimateSeconds,type PrintSpeed} from '../../plotter/timing.ts'
import {preparePhoto,type PreparedPhoto} from './photo.ts'
import {tracePhoto,type TraceRequest} from './process.ts'
import {initialThreshold,type TracePreview} from './trace.ts'

export type TraceSource=Pick<TraceRequest,'image'|'region'|'labels'|'excluded'|'labelLevel'>&{space:FigureSpace;speed:PrintSpeed}
export type Preset='ink'|'labels'|'edges'|'groups'
export const photoThreshold=(percent:number)=>Math.round(80+percent*1.62)
export const groupDetail=40
export interface Choice {
  preset:Preset
  preview:TracePreview
  threshold:number
  invert:boolean
  seconds:number
  recommended?:boolean
}

// Count letter-sized islands in the visible foreground, ignoring isolated noise.
// A padded border keeps diagonal neighbours from wrapping at the image edge.
function smallComponents({width,height,gray}:PreparedPhoto,threshold:number){
  const stride=width+2,mask=new Uint8Array(stride*(height+2)),queue=new Int32Array(gray.length)
  const steps=[-stride-1,-stride,-stride+1,-1,1,stride-1,stride,stride+1]
  for(let i=0;i<gray.length;i++)if(gray[i]<=threshold)mask[i+stride+1+2*Math.floor(i/width)]=1
  let count=0
  for(let start=stride;start<mask.length-stride;start++){
    if(!mask[start])continue
    let end=1,left=width,right=0,bottom=0
    mask[start]=0;queue[0]=start
    for(let j=0;j<end;j++){
      const p=queue[j],x=p%stride
      left=Math.min(left,x);right=Math.max(right,x);bottom=Math.max(bottom,p)
      for(const step of steps)if(mask[p+step]){
        mask[p+step]=0;queue[end++]=p+step
      }
    }
    const h=Math.floor(bottom/stride)-Math.floor(start/stride)+1
    if(end>=5&&h>=4&&h<=32&&right-left<32)count++
  }
  return count
}

function analyse(source:TraceSource){
  const area=preparePhoto(source.image,source.region,'ink',false,source.excluded)
  const visible=area.visible
  const invert=area.gray.reduce((count,g)=>count+Number(g<70),0)>
    .75*(visible?visible.reduce((n,v)=>n+v,0):area.gray.length)
  if(invert)for(let i=0;i<area.gray.length;i++)if(!visible||visible[i])area.gray[i]=255-area.gray[i]
  const pixels=visible?area.gray.filter((_,i)=>visible[i]):area.gray
  const threshold=initialThreshold(pixels)
  let ink=0,dark=0,light=0,white=0
  for(const value of pixels){
    if(value<=threshold){ink++;dark+=value}
    else light+=value
    if(value>=235)white++
  }
  const background=light/Math.max(1,pixels.length-ink)
  const contrast=background-dark/Math.max(1,ink)
  const photo=ink>pixels.length*.33 || (white<pixels.length*.3 && (contrast<95||ink>pixels.length*.18))
  const labels=source.labels.length>0||(!photo&&smallComponents(area,threshold)>=3)
  return {threshold,photo,labels,invert}
}

export function suggestTraces(source:TraceSource):Choice[]{
  const {threshold,photo,labels,invert}=analyse(source)
  const choices:{choice:Choice;score:number}[]=[]
  // Each cost term is at most one, so speed cannot outweigh likely lettering.
  const priority=labels?{labels:0,ink:3,edges:6}:photo?{edges:0,ink:3,labels:3}:{ink:0,labels:.5,edges:3}
  let failure:unknown
  for(const preset of ['ink','labels','edges','groups'] as const){
    const groups=preset==='groups',edges=preset==='edges'||groups,detail=preset==='labels'
    const cut=edges?photoThreshold(groups?groupDetail:42):threshold
    try{
      const preview=tracePhoto({...source,mode:edges?'edges':'ink',invert:!edges&&invert,fast:edges,
        strategy:groups?'groups':'nearby',gap:0,options:{threshold:cut,clean:!detail,detail,smooth:true,simplifyDense:true}})
      const {drawing}=preview,scale=imageScale(drawing,source.space)
      const seconds=estimateSeconds(drawing.strokes,source.speed,scale)
      const short=drawing.strokes.filter(line=>strokeLength(line)*scale<.8).length
      const score=groups?Infinity:priority[preset]+seconds/(seconds+120)+short/drawing.strokes.length
      choices.push({choice:{preset,preview,threshold:cut,invert:!edges&&invert,seconds},score})
    }catch(error){failure??=error}
  }
  if(!choices.length)throw failure

  const best=choices.reduce((a,b)=>a.score<=b.score?a:b).choice
  best.recommended=true
  return choices.map(item=>item.choice).sort((a,b)=>a.seconds-b.seconds)
}
