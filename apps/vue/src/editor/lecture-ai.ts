import type {instructions} from './transform-prompt.mjs'
const endpoint='./api/lecture'
export const maxBytes=96000
export const tooLarge=(text:string)=>new TextEncoder().encode(text).length>maxBytes

export async function available(signal:AbortSignal){
  try{
    const r=await fetch(endpoint,{signal,redirect:'error',cache:'no-store',credentials:'omit'})
    return r.ok&&(await r.json()).available===true
  }catch{return false}
}
export async function ask(text:string,task:'generate'|'summary'|keyof typeof instructions,signal:AbortSignal,send=fetch,progress?:(text:string)=>void){
  if(!text.trim()||tooLarge(text))throw Error('Проверьте размер текста.')
  const response=await send(endpoint,{method:'POST',signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json',Accept:progress?'application/x-ndjson':'application/json'},body:JSON.stringify({task,text})}).catch(()=>null)
  const hints:Record<number,string>={413:'Сократите текст до 96 КБ.',422:'Ответ обрезан. Попробуйте меньший фрагмент.',429:'Сервер занят или исчерпан лимит. Попробуйте позже.',503:'Обработка на сервере пока не подключена.'}
  if(!response?.ok)throw Error(hints[response?.status??0]??'Сервер не ответил. Исходный текст сохранён.')
  if(response.body&&response.headers.get('content-type')?.includes('application/x-ndjson')){
    const stream=response.body.pipeThrough(new TextDecoderStream()).getReader()
    let buffer='',text=''
    try{
      while(true){
        const part=await stream.read()
        if(part.done)break
        buffer+=part.value
        const lines=buffer.split('\n')
        buffer=lines.pop()!
        for(const line of lines){
          if(!line.trim())continue
          const event=JSON.parse(line)
          if(event.error)throw Error(hints[event.error]??'Генерация прервалась. Попробуйте ещё раз.')
          if(typeof event.delta==='string'){text+=event.delta;progress?.(text)}
          if(event.done&&text.trim())return {text:text.trim(),cost:typeof event.cost==='number'?event.cost:undefined}
        }
      }
      throw Error('Ответ прервался. Попробуйте ещё раз.')
    }finally{void stream.cancel().catch(()=>{})}
  }
  const data=await response.json().catch(()=>null)
  if(typeof data?.text!=='string'||!data.text.trim())throw Error('Сервер не вернул текст.')
  return {text:data.text as string,cost:typeof data.cost==='number'?data.cost:undefined}
}
