import {databaseName} from '../../pilot/owner.ts'
import type {Fragment} from './fragments'

export interface ShelfItem {id:string;name:string;count:number;updated:number}
export interface Position {fileId:string;work:string;page:number;pending:number}
export interface Session {fileId:string;work:string;page:number;zoom:number;queue:Fragment[]}
type Store='files'|'shelf'|'sessions'|'positions'

// Local-only originals and unfinished selections never enter notebook history
// or the portable library archive. Listing the shelf does not read file bytes.
let connection:Promise<IDBDatabase>|undefined
function open(){
  if(!connection)connection=new Promise<IDBDatabase>((resolve,reject)=>{
    const req=indexedDB.open(databaseName('plottery-imports'),2)
    req.onupgradeneeded=()=>{
      const db=req.result
      if(!db.objectStoreNames.contains('shelf')){
        db.createObjectStore('shelf',{keyPath:'id'})
        db.createObjectStore('files')
        db.createObjectStore('sessions',{keyPath:['fileId','work']})
      }
      db.createObjectStore('positions',{keyPath:['fileId','work']}).createIndex('work','work')
    }
    req.onerror=()=>reject(req.error)
    req.onsuccess=()=>{
      const db=req.result
      db.onversionchange=()=>{db.close();connection=undefined}
      resolve(db)
    }
  }).catch(e=>{connection=undefined;throw e})
  return connection
}
async function transact<T>(stores:Store[],mode:IDBTransactionMode,run:(tx:IDBTransaction)=>IDBRequest<T>){
  const db=await open()
  return new Promise<T>((resolve,reject)=>{
    const tx=db.transaction(stores,mode)
    tx.onabort=()=>reject(tx.error??Error('Не удалось сохранить файл'))
    try{
      const result=run(tx)
      tx.oncomplete=()=>resolve(result.result)
    }catch(e){tx.abort();reject(e)}
  })
}
export async function fingerprint(bytes:ArrayBuffer){
  const digest=await crypto.subtle.digest('SHA-256',bytes)
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('')
}
export async function listShelf():Promise<ShelfItem[]>{
  const rows=await transact(['shelf'],'readonly',tx=>tx.objectStore('shelf').getAll())
  return rows.sort((a,b)=>b.updated-a.updated)
}
export async function readCopy(id:string):Promise<Blob>{
  const blob=await transact(['files'],'readonly',tx=>tx.objectStore('files').get(id))
  if(!blob)throw Error('Локальная копия недоступна. Добавьте файл заново.')
  return blob
}
export function saveCopy(row:ShelfItem,blob?:Blob){
  return transact(['shelf','files'],'readwrite',tx=>{
    if(blob)tx.objectStore('files').put(blob,row.id)
    return tx.objectStore('shelf').put(row)
  })
}
export function sessionFor(id:string,work:string):Promise<Session|undefined>{
  return transact(['sessions'],'readonly',tx=>tx.objectStore('sessions').get([id,work]))
}
export function positionsFor(work:string):Promise<Position[]>{
  return transact(['positions'],'readonly',tx=>tx.objectStore('positions').index('work').getAll(work))
}
export function saveSession(value:Session){
  return transact(['sessions','positions'],'readwrite',tx=>{
    const {fileId,work,page}=value
    tx.objectStore('positions').put({fileId,work,page,pending:value.queue.length})
    return tx.objectStore('sessions').put(value)
  })
}
export function removeCopy(id:string){
  return transact(['shelf','files','sessions','positions'],'readwrite',tx=>{
    const range=IDBKeyRange.bound([id],[id,[]])
    tx.objectStore('sessions').delete(range)
    tx.objectStore('positions').delete(range)
    tx.objectStore('files').delete(id)
    return tx.objectStore('shelf').delete(id)
  })
}
