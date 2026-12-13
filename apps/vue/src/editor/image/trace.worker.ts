import {traceImage,type GrayImage,type TraceOptions} from './trace'
import {preparePhoto,silhouette,type ImageMode,type ImageRegion} from './photo'
import {routeImageStrokes,strokeLength} from '../../rendering/image-strokes'

self.onmessage=(event:MessageEvent<{image:GrayImage;options:TraceOptions;region:ImageRegion;mode:ImageMode;invert:boolean;fast:boolean}>)=>{
  try {
    const {image,options,region,mode,invert}=event.data
    const result=mode==='silhouette'
      ?silhouette(region.kind==='outline'?region.points:[])
      :traceImage(preparePhoto(image,region,mode,invert),options)
    const {drawing}=result
    const hatches=result.hatchCount?drawing.strokes.slice(-result.hatchCount):[]
    const outlines=routeImageStrokes(drawing.strokes.slice(0,drawing.strokes.length-result.hatchCount))
    const nominalScale=Math.min(.36,115/drawing.width,68/drawing.height)
    const kept=event.data.fast?outlines.filter(line=>strokeLength(line)*nominalScale>=.8):outlines
    const printable=kept.length?kept:outlines
    if(printable.length<outlines.length)result.omitted=(result.omitted??0)+outlines.length-printable.length
    drawing.strokes=routeImageStrokes([...printable,...hatches])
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
