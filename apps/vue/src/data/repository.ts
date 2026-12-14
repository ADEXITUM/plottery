import { blankState, migrateBed, type Library, type Records } from './model'
import '../handwriting/engine'

type Kind = keyof Records
export const ids = {user:'local-user',handwriting:'personal-hand',document:'current-letter'} as const
export interface Repository {
  load<K extends Kind>(kind:K,id:string):Promise<{value:Records[K];updatedAt?:string}>
  save<K extends Kind>(kind:K,id:string,value:Records[K]):Promise<void>
  replace(records:Records):Promise<void>
  list<K extends keyof Library>(kind:K):Promise<Library[K][]>
  put<K extends keyof Library>(kind:K,value:Library[K]):Promise<void>
  remove(kind:keyof Library,id:string):Promise<void>
}
function key(kind:Kind,id:string) { return 'plottery.v1.'+kind+'.'+id }
function writeRecord(kind:Kind,id:string,value:Records[Kind]) {
  localStorage.setItem(key(kind,id),JSON.stringify({version:1,id,updatedAt:new Date().toISOString(),value}))
}
function installLocalDocument(records:Records) {
  const undo=new Map<string,string|null>()
  try {
    for(const kind of Object.keys(ids) as Kind[]) {
      const k=key(kind,ids[kind]),before=localStorage.getItem(k)
      writeRecord(kind,ids[kind],records[kind]);undo.set(k,before)
    }
  } catch(e) {
    for(const [k,raw] of undo) {if(raw===null)localStorage.removeItem(k);else localStorage.setItem(k,raw)}
    throw e
  }
}
let database:Promise<IDBDatabase>|undefined
function libraryDatabase() {
  database??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('plottery-library',1)
    request.onupgradeneeded=()=>{
      for(const kind of ['hands','documents','prints'])request.result.createObjectStore(kind,{keyPath:'id'})
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  }).catch(error=>{database=undefined;throw error})
  return database
}
async function libraryRequest<T>(kind:keyof Library,mode:IDBTransactionMode,perform:(store:IDBObjectStore)=>IDBRequest<T>) {
  const db=await libraryDatabase()
  return new Promise<T>((resolve,reject)=>{
    const transaction=db.transaction(kind,mode)
    const request=perform(transaction.objectStore(kind))
    transaction.oncomplete=()=>resolve(request.result)
    transaction.onabort=()=>reject(transaction.error??request.error)
  })
}
function migrated<K extends Kind>(kind:K):Records[K] {
  const state=blankState()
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
    const raw=localStorage.getItem(key(kind,id))
    if(!raw) return {value:migrated(kind)}
    const record=JSON.parse(raw)
    if(record.version!==1 || record.id!==id || !record.value || typeof record.value!=='object') throw new Error('Неверная версия записи')
    if(kind==='document') {
      const {math,blocks,...document}=record.value
      record.value={...document,blocks:blocks??math??[]}
    }
    if(kind==='user'&&record.value.bed)record.value.bed=migrateBed(record.value.bed)
    return {value:record.value,updatedAt:record.updatedAt}
  },
  async save(kind,id,value) {
    writeRecord(kind,id,value)
  },
  async replace(records) {
    installLocalDocument(records)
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
