import {shallowRef,watch} from 'vue'
import {snapshot,useStudio} from '../data/store'
import type {PrintCopy,Records} from '../data/model'
import {plotter,jobDigest} from './controller'

import type {Series} from './print-series'
export {printSeries} from './print-series'

// The pilot commits ready pages before dispatch. The studio's print history
// below still requires a confirmed park and records interrupted spreads.
export async function archiveRequest(job:string,speed:PrintCopy['speed'],title:string,right?:string){
  if(import.meta.env.VITE_EDITION!=='pro')return
  try{
    const {savePrepared}=await import('../pilot/prepared')
    await savePrepared(job,speed,title,right)
  }
  catch{throw Error('Не удалось сохранить готовую страницу. Проверьте свободное место в браузере. Задание не отправлено.')}
}

export function usePrintArchive() {
  const series=shallowRef<Series>()
  const store=useStudio()
  const attempt=shallowRef<{before:number;digest:string;right?:string;leftSaved:boolean;records:Records;speed:PrintCopy['speed']}>()
  let requestId=0

  async function track(job:string,speed:PrintCopy['speed'],source:Records=store.state,rightJob?:string) {
    const id=++requestId
    const before=plotter.value?.run??0,records=snapshot(source)
    attempt.value=undefined
    try {
      const [digest,right]=await Promise.all([jobDigest(job),rightJob?jobDigest(rightJob):undefined])
      if(id===requestId)attempt.value={before,digest,right,leftSaved:false,records,speed}
    } catch {store.saveError='Не удалось подготовить запись для истории печати.'}
  }

  watch([plotter,attempt],([status,started])=>{
    if(!started||!status||status.run<=started.before)return
    const {records,speed}=started
    const {simulated,run,pages,singlePage}=status
    function save(page:number,digest:string,elapsedSeconds:number,incomplete=false){
      const previous=series.value,id=records.document.id
      const adjacent=previous&&previous.id===id&&previous.page+1===page&&previous.simulated===simulated
      if(!incomplete)series.value=singlePage||!id?undefined:{
        id,page,simulated,run,count:adjacent?previous.count+1:1,
        seconds:elapsedSeconds+(adjacent?previous.seconds:0),
      }
      void store.saveEntry('prints',{
        id:crypto.randomUUID(),updatedAt:new Date().toISOString(),records,page,pages,elapsedSeconds,
        simulated,digest,speed,incomplete:incomplete||undefined,
      }).catch(()=>{store.saveError='Не удалось сохранить запись в историю печати.'})
    }
    if(started.right){
      const pair=status.spread
      if(!pair?.leftParked||pair.leftDigest!==started.digest||pair.rightDigest!==started.right)return
      if(!started.leftSaved){
        started.leftSaved=true
        save(pair.leftPage,started.digest,pair.leftSeconds)
      }
      if(status.busy)return
      if(status.phase==='error'||status.phase==='stopped'){
        attempt.value=undefined
        save(pair.leftPage+1,started.right,status.page===pair.leftPage?0:status.elapsedSeconds,true)
        return
      }
      if(status.page!==pair.leftPage+1)return
    }
    const digest=started.right??started.digest
    if(status.busy||status.phase!=='print'||status.jobDigest!==digest||status.down||!status.page||!status.strokes||status.sent!==status.strokes)return
    attempt.value=undefined
    save(status.page,digest,status.elapsedSeconds)
  },{flush:'sync'})
  return {track,series,resetSeries:()=>{series.value=undefined}}
}
