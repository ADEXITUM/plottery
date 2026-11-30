import {traceImage,type GrayImage,type TraceOptions} from './trace'

self.onmessage=(event:MessageEvent<{image:GrayImage;options:TraceOptions}>)=>{
  try {self.postMessage(traceImage(event.data.image,event.data.options))}
  catch(error) {self.postMessage({error:error instanceof Error?error.message:'Не удалось выделить штрихи.'})}
}
