import {initialThreshold,traceImage,type GrayImage,type TraceOptions} from './trace'
import {preparePhoto,silhouette,type CropRect,type ImageMode,type ImageRegion} from './photo'
import {joinNearby,routeImageStrokes,strokeLength} from '../../rendering/image-strokes'

// Apply a local threshold to the original ink before thinning.
function prepareLabels(image:GrayImage,boxes:CropRect[]){
  const mask=new Uint8Array(image.gray.length)
  const raw=image.gray.slice()
  for(const box of boxes){
    const pixels:number[]=[]
    for(let y=Math.floor(box.y);y<Math.min(image.height,box.y+box.height);y++)
      for(let x=Math.floor(box.x);x<Math.min(image.width,box.x+box.width);x++)
        pixels.push(y*image.width+x)
    const cut=initialThreshold(Uint8Array.from(pixels,i=>raw[i]))
    for(const i of pixels){
      mask[i]=1
      image.gray[i]=raw[i]<=cut?0:255
    }
  }
  return mask
}

self.onmessage=(event:MessageEvent<{image:GrayImage;options:TraceOptions;region:ImageRegion;mode:ImageMode;invert:boolean;fast:boolean;gap:number;labels:CropRect[]}>)=>{
  try {
    const {image,options,region,mode,invert}=event.data
    const labels=mode==='ink'&&region.kind==='all'?event.data.labels:[]
    const prepared=mode==='silhouette'?undefined:preparePhoto(image,region,mode,invert)
    if(prepared&&labels?.length)options.preserve=prepareLabels(prepared,labels)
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
    drawing.strokes=joinNearby(route,event.data.gap,protect)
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
