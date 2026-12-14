import {tracePhoto,type TraceRequest} from './process'

self.onmessage=(event:MessageEvent<TraceRequest>)=>{
  try {
    self.postMessage(tracePhoto(event.data))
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
