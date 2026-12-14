<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import type {DocumentPages} from '../rendering/document-layout'
import {size} from '../data/notebook-paper'
import {centered,sheetTransform,upperRightPark} from './bed'
import {setPlotterInk} from './bed-export'
import {inkStrokes} from './sheet-job'
import {estimateSeconds,approximate} from './timing'
import {printSpeed} from './print-speed'
import Icon from '../components/Icon.vue'

const props=defineProps<{pages:DocumentPages;index:number}>()
const times=ref<number[]>([]),unavailable=ref(false)
const total=computed(()=>times.value.reduce((sum,t)=>sum+t,0))
const hint=computed(()=>unavailable.value?'Проверьте размещение и количество точек на листе.':
  (printSpeed.value==='fast'?'Быстрая':'Обычная')+' скорость, ход 5 мм. Без ожидания между листами.')

// Debounce edits, yield between sheets, and never leave the measuring SVG in the editor.
watch([()=>props.pages,printSpeed],([pages,speed],_,onCleanup)=>{
  times.value=[];unavailable.value=false
  let index=0
  const results:number[]=[]
  function measure(){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
    const host=document.createElementNS('http://www.w3.org/2000/svg','g')
    svg.style.cssText='position:fixed;visibility:hidden;pointer-events:none;top:0;left:0'
    svg.append(host)
    try{
      const page=pages.paper(index),sheet=size(page)
      host.setAttribute('transform',sheetTransform(sheet,page.bedPlacement??centered(sheet)))
      setPlotterInk(host,pages,index)
      document.body.append(svg)
      results.push(estimateSeconds(inkStrokes(host),speed,1,5,[upperRightPark.x,upperRightPark.y]))
      if(++index<pages.count)timer=setTimeout(measure,16)
      else times.value=results
    }catch{unavailable.value=true}
    finally{svg.remove()}
  }
  let timer=setTimeout(measure,500)
  onCleanup(()=>clearTimeout(timer))
},{immediate:true})
</script>
<template>
  <span class="estimate" :title="hint">
    <Icon name="clock"/>
    <template v-if="total">
      <span>{{pages.count>1?'Весь документ':'Печать'}} <b>{{approximate(total)}}</b></span>
      <span v-if="pages.count>1 && times[index]">Стр. {{index+1}} <b>{{approximate(times[index])}}</b></span>
    </template>
    <span v-else>{{unavailable?'Нет оценки времени':'Считаем время…'}}</span>
  </span>
</template>
<style scoped>
.estimate{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:.82rem;color:var(--muted);font-variant-numeric:tabular-nums}
.estimate .icon,.estimate b{color:var(--accent)}
.estimate span+span{border-left:1px solid var(--line);padding-left:8px}
</style>
