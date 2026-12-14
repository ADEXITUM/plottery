import {shallowRef,watch,type InjectionKey,type ShallowRef} from 'vue'
import {snapshot,useStudio} from '../data/store'
import type {PrintCopy,Records} from '../data/model'
import {plotter,jobDigest} from './controller'

interface Series {id:string;page:number;count:number;seconds:number;run:number;simulated:boolean}
export const printSeries:InjectionKey<ShallowRef<Series|undefined>>=Symbol('printSeries')

export function usePrintArchive() {
  const series=shallowRef<Series>()
  const store=useStudio()
  const attempt=shallowRef<{before:number;digest:string;records:Records;speed:PrintCopy['speed']}>()
  let requestId=0

  async function track(job:string,speed:PrintCopy['speed'],source:Records=store.state) {
    const id=++requestId
    const before=plotter.value?.run??0,records=snapshot(source)
    attempt.value=undefined
    try {
      const digest=await jobDigest(job)
      if(id===requestId)attempt.value={before,digest,records,speed}
    } catch {store.saveError='Не удалось подготовить запись для истории печати.'}
  }

  watch([plotter,attempt],([status,started])=>{
    if(!started||!status||status.run<=started.before||status.busy||status.phase!=='print'||status.jobDigest!==started.digest)return
    if(status.down||!status.page||!status.strokes||status.sent!==status.strokes)return
    attempt.value=undefined
    const previous=series.value,id=started.records.document.id
    const adjacent=previous&&previous.id===id&&previous.page+1===status.page&&previous.simulated===status.simulated
    series.value=status.singlePage||!id?undefined:{
      id,page:status.page,simulated:status.simulated,run:status.run,
      count:adjacent?previous.count+1:1,
      seconds:status.elapsedSeconds+(adjacent?previous.seconds:0),
    }
    void store.saveEntry('prints',{
      id:crypto.randomUUID(),updatedAt:new Date().toISOString(),records:started.records,
      page:status.page,pages:status.pages,elapsedSeconds:status.elapsedSeconds,simulated:status.simulated,digest:started.digest,speed:started.speed,
    }).catch(()=>{store.saveError='Печать завершилась. Запись в историю сохранить не удалось.'})
  },{flush:'sync'})
  return {track,series,resetSeries:()=>{series.value=undefined}}
}
