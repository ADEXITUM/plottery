import {instruction} from './transform-prompt.mjs'
import type {Format} from './transform'

export type Model='base'|'small'|'qwen'
export interface StorageRow {id:Model;total:number;remaining:number;installed:boolean}
interface Registry {
  inventory():Promise<StorageRow[]>
  install(id:Model,signal:AbortSignal,progress:(bytes:number,total:number)=>void):Promise<void>
  removeModels(ids:Model[]):Promise<void>
}
export const megabytes=(n:number)=>Math.ceil(n/1e6)+' МБ'
const asset=(name:string)=>new URL('speech/'+name,document.baseURI).href
export function registry():Promise<Registry>{
  return import(/* @vite-ignore */ asset('models.js'))
}

export async function generateLocal(text:string,format:Format,signal:AbortSignal,
  progress:(status:string)=>void,stream:(delta:string)=>void){
  signal.throwIfAborted()
  const worker=new Worker(asset('text-worker.js'),{type:'module'})
  const stop=()=>worker.terminate()
  try{
    return await new Promise<{text:string;truncated:boolean}>((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
      const fail=()=>reject(Error('Qwen не запустилась. Проверьте модель в профиле и свободную память.'))
      worker.onerror=fail
      worker.onmessage=({data})=>{
        switch(data.phase){
          case 'loading':progress('Загружаем Qwen в память');break
          case 'running':progress('Генерация на CPU · '+data.tokens+' ток.');break
          case 'partial':stream(data.delta);break
          case 'done':
            if(!data.text.trim())reject(Error('Qwen вернула пустой ответ.'))
            else resolve({text:data.text,truncated:data.truncated})
            break
          case 'error':fail()
        }
      }
      worker.postMessage({text,system:instruction(format)})
    })
  }finally{stop()}
}
