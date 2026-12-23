import type {Records} from '../data/model'
import {sampleHandwriting} from '../sample/draft'

export interface User {id:string;email:string;admin:boolean;pro:boolean;expiresAt:number|null}
export interface Plan {days:number;amount:number;currency:string}
interface Session {
  user:User|null
  plans:Plan[]
  orders:(Plan&{id:string;status:'pending'|'paid'|'cancelled'|'refunded';createdAt:number})[]
}
export async function access(path='session',body?:object):Promise<Session>{
  const options=body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{}
  const response=await fetch('/api/access/'+path,{...options,cache:'no-store',signal:AbortSignal.timeout(12000)})
    .catch(()=>{throw Error('Нет связи со стендом. Проверьте подключение и повторите.')})
  const result=await response.json()
  if(!response.ok)throw Error(result.error||'Не удалось проверить доступ.')
  return result
}
const handKey='plottery.transfer.v1'
export function transfer(owner:string,handwriting?:Records['handwriting']){
  if(handwriting)sessionStorage.setItem(handKey,JSON.stringify({owner,handwriting:sampleHandwriting(handwriting)}))
  else sessionStorage.removeItem(handKey)
}
export function transferred(owner:string){
  try{
    const raw=sessionStorage.getItem(handKey)
    if(!raw)return
    const data=JSON.parse(raw)
    if(owner===data.owner)return sampleHandwriting(data.handwriting)
  }catch{ /* A damaged transfer never replaces an existing document. */ }
  finally{try{sessionStorage.removeItem(handKey)}catch{ /* Storage disabled. */ }}
}
const archiveKey='plottery.archive.owner'
export function rememberOwner(id?:string){
  try{
    if(id)localStorage.setItem(archiveKey,id)
    else localStorage.removeItem(archiveKey)
  }catch{ /* Online sessions still work without offline restore. */ }
}
export function lastOwner(){try{return localStorage.getItem(archiveKey)}catch{return null}}
export function notifySession(sender?:BroadcastChannel){
  const channel=sender??new BroadcastChannel('plottery.session')
  channel.postMessage('refresh')
  if(!sender)channel.close()
}
