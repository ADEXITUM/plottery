import {shallowRef,watch} from 'vue'
import {snapshot,useStudio} from '../data/store'
import type {PrintCopy,Records} from '../data/model'
import {plotter} from './desktop'

export function usePrintArchive() {
  const store=useStudio()
  const attempt=shallowRef<{before:number;digest:string;records:Records;speed:PrintCopy['speed']}>()
  let requestId=0

  async function track(job:string,speed:PrintCopy['speed'],source:Records=store.state) {
    const id=++requestId
    const before=plotter.value?.run??0,records=snapshot(source)
    attempt.value=undefined
    try {
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(job))
      if(id===requestId)attempt.value={before,digest:Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join(''),records,speed}
    } catch {store.saveError='Не удалось подготовить запись для истории печати.'}
  }

  watch([plotter,attempt],([status,started])=>{
    if(!started||!status||status.run<=started.before||status.busy||status.phase!=='print'||status.jobDigest!==started.digest)return
    if(status.down||!status.page||!status.strokes||status.sent!==status.strokes)return
    attempt.value=undefined
    void store.saveEntry('prints',{
      id:crypto.randomUUID(),updatedAt:new Date().toISOString(),records:started.records,
      page:status.page,pages:status.pages,simulated:status.simulated,digest:started.digest,speed:started.speed,
    }).catch(()=>{store.saveError='Печать завершилась. Запись в историю сохранить не удалось.'})
  },{flush:'sync'})
  return track
}
