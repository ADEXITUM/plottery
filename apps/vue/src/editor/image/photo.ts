import type {PenPoint} from '../../data/model'
import type {GrayImage,TracePreview} from './trace'

export type ImageRegion = {kind:'all'} | {kind:'crop';rect:CropRect} | {kind:'outline';points:PenPoint[]}
export interface CropRect {x:number;y:number;width:number;height:number}
export type ImageMode = 'ink'|'edges'|'silhouette'

export function cropBetween(a:PenPoint,b:PenPoint):CropRect {
  return {x:Math.min(a[0],b[0]),y:Math.min(a[1],b[1]),width:Math.abs(a[0]-b[0]),height:Math.abs(a[1]-b[1])}
}

function photoEdges({width,height,gray}:GrayImage) {
  const smooth=new Uint8Array(gray.length),edges=new Uint8Array(gray.length).fill(255)
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x,left=x?i-1:i,right=x+1<width?i+1:i
    const top=y?i-width:i,bottom=y+1<height?i+width:i
    smooth[i]=(4*gray[i]+gray[left]+gray[right]+gray[top]+gray[bottom])/8
  }
  const strength=new Float32Array(gray.length),direction=new Int32Array(gray.length)
  for(let y=1;y<height-1;y++)for(let x=1;x<width-1;x++){
    const i=y*width+x,a=i-width,b=i+width
    const dx=smooth[a+1]+2*smooth[i+1]+smooth[b+1]-smooth[a-1]-2*smooth[i-1]-smooth[b-1]
    const dy=smooth[b-1]+2*smooth[b]+smooth[b+1]-smooth[a-1]-2*smooth[a]-smooth[a+1]
    strength[i]=Math.hypot(dx,dy)/4
    const ax=Math.abs(dx),ay=Math.abs(dy)
    direction[i]=ay<ax*.414?1:ax<ay*.414?width:dx*dy>=0?width+1:width-1
  }
  for(let i=width+1;i<gray.length-width-1;i++){
    const s=strength[i],d=direction[i]
    if(s>0&&s>=strength[i-d]&&s>strength[i+d])edges[i]=255-Math.min(254,Math.round(s*2.8))
  }
  return edges
}

function crossings(points:PenPoint[],y:number) {
  const result:number[]=[]
  for(let i=0;i<points.length;i++){
    const [x1,y1]=points[i],[x2,y2]=points[(i+1)%points.length]
    if((y1>y)!==(y2>y))result.push(x1+(x2-x1)*(y-y1)/(y2-y1))
  }
  return result.sort((a,b)=>a-b)
}

export interface PreparedPhoto extends GrayImage {visible?:Uint8Array}
export function preparePhoto(image:GrayImage,region:ImageRegion,mode:'ink'|'edges',invert=false,excluded:CropRect[]=[]):PreparedPhoto {
  const area=region.kind==='crop'?region.rect:{x:0,y:0,width:image.width,height:image.height}
  const x0=Math.max(0,Math.floor(area.x)),y0=Math.max(0,Math.floor(area.y))
  const width=Math.min(image.width,Math.ceil(area.x+area.width))-x0
  const height=Math.min(image.height,Math.ceil(area.y+area.height))-y0
  if(width<1||height<1)throw Error('Выделите область побольше.')
  const gray=new Uint8Array(width*height)
  for(let y=0;y<height;y++){
    const i=(y0+y)*image.width+x0
    gray.set(image.gray.subarray(i,i+width),y*width)
  }
  if(invert&&mode==='ink')for(let i=0;i<gray.length;i++)gray[i]=255-gray[i]
  const prepared=mode==='edges'?photoEdges({width,height,gray}):gray
  if(region.kind!=='outline'&&!excluded.length)return {width,height,gray:prepared}
  const visible=new Uint8Array(prepared.length)
  if(region.kind==='outline'){
    for(let y=0;y<height;y++){
      const limits=crossings(region.points,y+.5)
      for(let i=0;i+1<limits.length;i+=2){
        const left=Math.max(0,Math.ceil(limits[i]-.5)),right=Math.min(width,Math.ceil(limits[i+1]-.5))
        if(right>left)visible.fill(1,y*width+left,y*width+right)
      }
    }
  }else visible.fill(1)
  for(const box of excluded){
    const left=Math.max(0,box.x-x0),right=Math.min(width,box.x+box.width-x0)
    if(left>=right)continue
    for(let y=Math.max(0,box.y-y0);y<Math.min(height,box.y+box.height-y0);y++)
      visible.fill(0,y*width+left,y*width+right)
  }
  for(let i=0;i<visible.length;i++)if(!visible[i])prepared[i]=255
  return {width,height,gray:prepared,visible}
}

export function silhouette(points:PenPoint[]):TracePreview {
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1])
  const left=Math.min(...xs),top=Math.min(...ys),width=Math.max(...xs)-left,height=Math.max(...ys)-top
  const area=points.reduce((sum,[x,y],i)=>{
    const next=points[(i+1)%points.length]
    return sum+x*next[1]-y*next[0]
  },0)
  if(points.length<3||width<3||height<3||Math.abs(area)<12)throw Error('Замкните контур вокруг фигуры.')
  const stroke:PenPoint[]=points.map(([x,y])=>[x-left+1,y-top+1])
  stroke.push([...stroke[0]])
  return {drawing:{source:'image',width:width+2,height:height+2,strokes:[stroke]},offset:[left-1,top-1],hatchCount:0}
}
