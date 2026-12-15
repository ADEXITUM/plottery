import {createWorker,OEM,PSM,type Worker as TextWorker} from 'tesseract.js'
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import {canvas} from './reader'
import {listBreaks} from './selection'

export async function recognize(image:HTMLCanvasElement,signal:AbortSignal,progress:(percent:number)=>void){
  signal.throwIfAborted()
  let worker:TextWorker|undefined
  let stopped=false
  const langPath=new URL('./assets/ocr',document.baseURI).href
  progress(10)
  let rejectJob:(reason:Error)=>void
  const interrupted=new Promise<never>((_,reject)=>{rejectJob=reject})
  const cancel=()=>rejectJob(signal.reason)
  signal.addEventListener('abort',cancel,{once:true})
  const timer=setTimeout(()=>rejectJob(Error('Распознавание затянулось. Выберите область поменьше.')),90000)
  try{
    // Both language buffers and the WASM runtime are local build assets.
    const ready=createWorker('rus+eng',OEM.LSTM_ONLY,{
      workerPath,corePath,langPath,gzip:false,workerBlobURL:false,cacheMethod:'none',
      logger:m=>{
        if(!stopped&&m.status==='recognizing text')progress(25+Math.round(m.progress*74))
      },
      errorHandler:()=>rejectJob(Error('Не удалось запустить распознавание.'))
    }).then(w=>{
      if(stopped)void w.terminate()
      return w
    })
    worker=await Promise.race([ready,interrupted])
    progress(25)
    await Promise.race([worker.setParameters({tessedit_pageseg_mode:PSM.SINGLE_BLOCK,user_defined_dpi:'250'}),interrupted])
    const ctx=canvas(image.width+40,image.height+40)
    ctx.drawImage(image,20,20)
    const {data}=await Promise.race([worker.recognize(ctx.canvas),interrupted])
    const text=listBreaks(data.text.trim().replace(/\n\s*\n(?=\s*\d+[.)]\s)/g,'\n'))
    if(!/[\p{L}\p{N}]/u.test(text))throw Error('Текст не найден. Обведите печатные строки ближе к буквам.')
    return text
  }finally{
    stopped=true
    signal.removeEventListener('abort',cancel)
    clearTimeout(timer)
    await worker?.terminate()
  }
}
