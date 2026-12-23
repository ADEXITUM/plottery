import type {BedProfile,PenPoint} from '../data/model'
import {jobDigest} from '../plotter/status.ts'
import {databaseName,hasOwner} from './owner.ts'

type Speed='standard'|'fast'
interface Job {
  version:2
  device:'BtWriter'
  space:'grid-mm-right-down'
  clip:BedProfile
  paper:[PenPoint,PenPoint]
  face?:'lower'|'upper'|'upright-left'|'upright-right'
  page:{number:number;total:number;end?:number;single?:boolean;side?:'left'|'right'}
  home?:PenPoint
  inkTop?:number
  strokes:PenPoint[][]
}
export interface Entry {
  id:string
  digest:string
  speed:Speed
  title:string
  at:number
  page:number
  total:number
}

function damaged(){return Error('Не удалось проверить сохранённую страницу. Печать заблокирована.')}
function point(value:unknown):value is PenPoint{
  return Array.isArray(value)&&value.length===2&&value.every(Number.isFinite)
}
function parse(raw:string):Job {
  let job:Job
  try{job=JSON.parse(raw)}catch{throw damaged()}
  if(job?.version!==2||job.device!=='BtWriter'||job.space!=='grid-mm-right-down'||
    !['none','left','right','top','bottom'].includes(job.clip?.edge)||!Number.isFinite(job.clip.depth)||job.clip.depth<0||
    (job.face!==undefined&&!['lower','upper','upright-left','upright-right'].includes(job.face))||
    !Number.isSafeInteger(job.page?.number)||!Number.isSafeInteger(job.page.total)||
    job.page.number<1||job.page.total<job.page.number||
    (job.page.end!==undefined&&(!Number.isSafeInteger(job.page.end)||job.page.end<job.page.number||job.page.end>job.page.total))||
    (job.page.side!==undefined&&!['left','right'].includes(job.page.side))||
    (job.page.single!==undefined&&typeof job.page.single!=='boolean')||
    (job.inkTop!==undefined&&!Number.isFinite(job.inkTop))||(job.home!==undefined&&!point(job.home))||
    !Array.isArray(job.paper)||job.paper.length!==2||!job.paper.every(point)||
    !Array.isArray(job.strokes)||!job.strokes.length)throw damaged()
  const [[x,y],[right,bottom]]=job.paper
  let count=0
  for(const stroke of job.strokes){
    if(!Array.isArray(stroke)||stroke.length===0||(count+=stroke.length)>100000)throw damaged()
    for(const p of stroke){
      if(!point(p)||p[0]<=x||p[0]>=right||p[1]<=y||p[1]>=bottom)throw damaged()
    }
  }
  return job
}

// Keep the exact request string. Re-serializing it would change the hash used
// by the Go worker. Bind speed separately because it is a distinct RPC argument.
export async function preparePage(raw:string,speed:Speed,title:string){
  const job=parse(raw)
  const digest=await jobDigest(raw)
  const entry:Entry={id:digest+'.'+speed,digest,speed,title:title.trim()||'Без названия',at:Date.now(),
    page:job.page.number,total:job.page.total}
  return {entry,raw}
}

export async function verifyPage(entry:Entry,raw:unknown){
  if(typeof raw!=='string'||!entry||!['standard','fast'].includes(entry.speed)||
    entry.id!==entry.digest+'.'+entry.speed||await jobDigest(raw)!==entry.digest)throw damaged()
  const job=parse(raw)
  if(job.page.number!==entry.page||job.page.total!==entry.total)throw damaged()
  return {entry,raw,job}
}

async function storage<T>(stores:string[],mode:IDBTransactionMode,run:(tx:IDBTransaction)=>()=>T):Promise<T>{
  if(!hasOwner())throw Error('Откройте архив своего аккаунта.')
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open(databaseName('plottery-prepared'),1)
    open.onupgradeneeded=()=>{
      open.result.createObjectStore('entries',{keyPath:'id'})
      open.result.createObjectStore('jobs')
    }
    open.onsuccess=()=>resolve(open.result)
    open.onerror=()=>reject(open.error)
  })
  try{
    return await new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(stores,mode)
      tx.onabort=()=>reject(tx.error??Error('Хранилище недоступно.'))
      try{
        const result=run(tx)
        tx.oncomplete=()=>resolve(result())
      }catch(e){tx.abort();reject(e)}
    })
  }finally{db.close()}
}

export async function savePrepared(raw:string,speed:Speed,title:string,right?:string){
  const pages=await Promise.all((right?[raw,right]:[raw]).map(page=>preparePage(page,speed,title)))
  await storage(['entries','jobs'],'readwrite',tx=>{
    for(const {entry,raw} of pages){
      tx.objectStore('entries').put(entry)
      tx.objectStore('jobs').put(raw,entry.id)
    }
    return ()=>undefined
  })
}

export async function listPrepared(){
  const entries=await storage<Entry[]>(['entries'],'readonly',tx=>{
    const read=tx.objectStore('entries').getAll()
    return ()=>read.result
  })
  return entries.sort((a,b)=>b.at-a.at || a.page-b.page)
}

export async function loadPrepared(entry:Entry){
  const raw=await storage<unknown>(['jobs'],'readonly',tx=>{
    const read=tx.objectStore('jobs').get(entry.id)
    return ()=>read.result
  })
  return verifyPage(entry,raw)
}
