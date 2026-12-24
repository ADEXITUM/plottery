import {databaseName,hasOwner} from '../pilot/owner.ts'
import { blankState, migrateBed, type Library, type Records } from './model'
import '../handwriting/engine'

type Kind = keyof Records
export const ids = {user:'local-user',handwriting:'personal-hand',document:'current-letter'} as const
export interface Repository {
  load<K extends Kind>(kind:K,id:string):Promise<{value:Records[K];updatedAt?:string;missing?:boolean}>
  save<K extends Kind>(kind:K,id:string,value:Records[K]):Promise<void>
  replace(records:Records,entry?:Library['documents']):Promise<void>
  list<K extends keyof Library>(kind:K):Promise<Library[K][]>
  put<K extends keyof Library>(kind:K,value:Library[K]):Promise<void>
  remove(kind:keyof Library,id:string):Promise<void>
}
function key(kind:Kind,id:string) { return 'plottery.v1.'+kind+'.'+id }
export const collections=['hands','documents','prints'] as const
export const slotKinds=Object.keys(ids) as Kind[]
type Store=keyof Library|'drafts'|'originals'

function legacy(kind:Kind){
  if(hasOwner())return
  const id=ids[kind]
  const raw=localStorage.getItem(key(kind,id))
  if(raw===null)return
  const record=JSON.parse(raw)
  if(record?.version!==1||record.id!==id||!record.value||typeof record.value!=='object')throw Error('Неверная версия записи')
  return record
}

let database:Promise<IDBDatabase>|undefined
function libraryDatabase() {
  database??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open(databaseName('plottery-library'),2)
    let blocked=false
    request.onblocked=()=>{blocked=true;reject(Error('Закройте старые вкладки студии и обновите страницу.'))}
    request.onupgradeneeded=event=>{
      if(blocked){request.transaction!.abort();return}
      const db=request.result
      if(event.oldVersion===0)for(const kind of collections)db.createObjectStore(kind,{keyPath:'id'})
      const drafts=db.createObjectStore('drafts',{keyPath:'id'})
      db.createObjectStore('originals',{keyPath:'id'})
      // Copy timestamps unchanged. A failed upgrade rolls back the entire
      // transaction and leaves both the legacy slots and the v1 library intact.
      try{
        for(const kind of slotKinds){
          const record=legacy(kind)
          if(record)drafts.add(record)
        }
      }catch(error){request.transaction!.abort();reject(error)}
    }
    request.onsuccess=()=>{
      const db=request.result
      db.onversionchange=()=>{db.close();database=undefined}
      resolve(db)
    }
    request.onerror=()=>reject(request.error)
  })
  return database
}

export async function transaction(stores:Store[],mode:IDBTransactionMode,perform:(tx:IDBTransaction)=>void){
  const db=await libraryDatabase()
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(stores,mode)
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error??Error('Запись отменена'))
    try{perform(tx)}catch(e){tx.abort();reject(e)}
  })
}

export async function libraryRequest<T>(kind:Store,mode:IDBTransactionMode,perform:(store:IDBObjectStore)=>IDBRequest<T>) {
  let request!:IDBRequest<T>
  await transaction([kind],mode,tx=>{request=perform(tx.objectStore(kind))})
  return request.result
}

export function writeDrafts(tx:IDBTransaction,records:Records){
  const updatedAt=new Date().toISOString()
  for(const kind of slotKinds)tx.objectStore('drafts').put({version:1,id:ids[kind],updatedAt,value:records[kind]})
}

function migrated<K extends Kind>(kind:K):Records[K] {
  const state=blankState()
  if(hasOwner()){
    state.user.theme='tide'
    return state[kind]
  }
  if(kind==='handwriting') {
    state.handwriting.hand=window.PocherkProfile.read(state.handwriting.hand)
    const old=JSON.parse(localStorage.getItem('roscherk.notebook.v1') || 'null')
    if(old && typeof old.text==='string' && old.letters && typeof old.letters==='object') state.handwriting.notebook=old
    for(const lang of ['ru','en'] as const) state.handwriting.passages[lang]=Number(localStorage.getItem('roscherk.passages.v1.'+lang))||0
  }
  if(kind==='user') {
    const theme=JSON.parse(localStorage.getItem('pocherk.design-look.v1') || 'null')?.theme
    if(theme==='tide' || theme==='apricot') state.user.theme=theme
  }
  return state[kind]
}
export const localRepository:Repository = {
  async load(kind,id) {
    const record=await libraryRequest('drafts','readonly',s=>s.get(id)).catch(error=>{
      // The editor may still offer a downloadable copy when storage is unavailable.
      const old=legacy(kind)
      if(!old)throw error
      return old
    })
    if(!record)return {value:migrated(kind),missing:true}
    if(record.version!==1||record.id!==id||!record.value||typeof record.value!=='object')throw Error('Неверная версия записи')
    if(kind==='document') {
      const {math,blocks,...document}=record.value
      record.value={...document,blocks:blocks??math??[]}
    }
    if(kind==='user'&&record.value.bed)record.value.bed=migrateBed(record.value.bed)
    return {value:record.value,updatedAt:record.updatedAt}
  },
  async save(_kind,id,value) {
    await libraryRequest('drafts','readwrite',s=>s.put({version:1,id,updatedAt:new Date().toISOString(),value}))
  },
  async replace(records,entry) {
    await transaction(entry?['documents','drafts']:['drafts'],'readwrite',tx=>{
      if(entry)tx.objectStore('documents').put(entry)
      writeDrafts(tx,records)
    })
  },
  async list(kind) {
    return libraryRequest(kind,'readonly',store=>store.getAll())
  },
  async put(kind,value) {
    await libraryRequest(kind,'readwrite',store=>store.put(value))
  },
  async remove(kind,id) {
    await libraryRequest(kind,'readwrite',store=>store.delete(id))
  },
}
