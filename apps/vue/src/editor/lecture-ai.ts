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
export async function ask(text:string,task:'generate'|'summary'|keyof typeof instructions,signal:AbortSignal,send=fetch){
  if(!text.trim()||tooLarge(text))throw Error('Проверьте размер текста.')
  return request({task,text},signal,send)
}
export function analyzeDiagram(image:string,signal:AbortSignal){
  return request({task:'diagram-image',image},signal,fetch)
}
async function request(input:{task:string;text:string}|{task:'diagram-image';image:string},signal:AbortSignal,send:typeof fetch){
  const response=await send(endpoint,{method:'POST',signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}).catch(()=>null)
  const hints:Record<number,string>={413:'Сократите текст до 96 КБ.',422:'Ответ обрезан. Попробуйте меньший фрагмент.',429:'Сервер занят или исчерпан лимит. Попробуйте позже.',503:'Обработка на сервере пока не подключена.'}
  if(!response?.ok)throw Error(hints[response?.status??0]??'Сервер не ответил. Исходный текст сохранён.')
  const data=await response.json().catch(()=>null)
  if(typeof data?.text!=='string'||!data.text.trim())throw Error('Сервер не вернул текст.')
  return {text:data.text as string,cost:typeof data.cost==='number'?data.cost:undefined}
}
