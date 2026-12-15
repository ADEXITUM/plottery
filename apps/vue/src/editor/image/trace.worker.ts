import {tracePhoto,type TraceRequest} from './process'
import {suggestTraces,type TraceSource} from './suggest'

self.onmessage=(event:MessageEvent<TraceRequest|TraceSource>)=>{
  const request=event.data
  try {
    self.postMessage('mode' in request?tracePhoto(request):suggestTraces(request))
  }
  catch(error) {
    let message=error instanceof Error?error.message:'Не удалось выделить штрихи.'
    if('mode' in request&&request.mode==='edges'){
      if(/весь фон|слишком много/i.test(message))message='Слишком много деталей. Уменьшите детализацию или обрежьте фото.'
      else if(/штрихов не видно/i.test(message))message='Границы не видны. Увеличьте детализацию.'
    }
    self.postMessage({error:message})
  }
}
