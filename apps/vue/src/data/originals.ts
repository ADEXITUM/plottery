import {libraryRequest} from './repository'
import type {ImageRecipe} from './image-recipe'

export interface Original {id:string;name:string;blob:Blob;recipe?:ImageRecipe}
export async function originalId(blob:Blob){
  const hash=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}

export const getOriginal=(id:string)=>libraryRequest<Original|undefined>('originals','readonly',s=>s.get(id))
export async function saveOriginal(file:File,recipe:ImageRecipe){
  const id=await originalId(file)
  const entry=await getOriginal(id)??{id,name:file.name,blob:file.slice(0,file.size,file.type)}
  await libraryRequest('originals','readwrite',s=>s.put({...entry,recipe}))
  return id
}
export const originals=()=>libraryRequest<Original[]>('originals','readonly',s=>s.getAll())
