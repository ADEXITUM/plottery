import {libraryRequest} from './repository'

export interface Original {id:string;name:string;blob:Blob}
export async function originalId(blob:Blob){
  const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}

export async function saveOriginal(file:File){
  const id=await originalId(file)
  if(!await libraryRequest('originals','readonly',s=>s.getKey(id))){
    const entry:Original={id,name:file.name,blob:file.slice(0,file.size,file.type)}
    await libraryRequest('originals','readwrite',s=>s.put(entry))
  }
  return id
}
export const originals=()=>libraryRequest<Original[]>('originals','readonly',s=>s.getAll())
