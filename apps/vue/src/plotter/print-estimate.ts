import {computed,ref,shallowRef,watch} from 'vue'
import type {DocumentPages} from '../rendering/document-layout'
import {estimatePage} from './page-time'
import {printSpeed} from './print-speed'

export function usePrintEstimate(source:()=>DocumentPages|undefined){
  type Time=ReturnType<typeof estimatePage>
  const times=shallowRef<Time[]>([]),unavailable=ref(false)
  const total=computed(()=>times.value.reduce((sum,t)=>sum+t.seconds,0))
  const hint=computed(()=>unavailable.value?'Проверьте размещение и количество точек на листе.':
    (printSpeed.value==='fast'?'Быстрая':'Обычная')+' скорость, ход 5 мм. Без ожидания между листами.')

  // Debounce edits, yield between sheets, and never leave the measuring SVG in the editor.
  watch([source,printSpeed],([pages,speed],_,onCleanup)=>{
    times.value=[];unavailable.value=false
    if(!pages)return
    let index=0
    const results:Time[]=[]
    const measure=()=>{
      try{
        results.push(estimatePage(pages,index,speed))
        if(++index<pages.count)timer=setTimeout(measure,16)
        else times.value=results
      }catch{unavailable.value=true}
    }
    let timer=setTimeout(measure,500)
    onCleanup(()=>clearTimeout(timer))
  },{immediate:true})
  return {times,total,unavailable,hint}
}
