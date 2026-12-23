<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import type {DocumentPages} from '../rendering/document-layout'
import {estimatePage} from './page-time'
import {approximate} from './timing'
import {printSpeed} from './print-speed'
import Icon from '../components/Icon.vue'

import type {Hand,LetterDocument,BedProfile} from '../data/model'
import type {RenderHand} from '../handwriting/engine'
import SpeedReview from './SpeedReview.vue'

const props=defineProps<{pages:DocumentPages;index:number;doc?:LetterDocument;hand?:RenderHand;bed?:BedProfile}>()
const emit=defineEmits<{apply:[patch:Partial<Hand>]}>()
const review=ref(false)
type Time=ReturnType<typeof estimatePage>
const times=ref<Time[]>([]),unavailable=ref(false)
const total=computed(()=>times.value.reduce((sum,t)=>sum+t.seconds,0))
const hint=computed(()=>unavailable.value?'Проверьте размещение и количество точек на листе.':
  (printSpeed.value==='fast'?'Быстрая':'Обычная')+' скорость, ход 5 мм. Без ожидания между листами.')

// Debounce edits, yield between sheets, and never leave the measuring SVG in the editor.
watch([()=>props.pages,printSpeed],([pages,speed],_,onCleanup)=>{
  review.value=false;times.value=[];unavailable.value=false
  let index=0
  const results:Time[]=[]
  function measure(){
    try{
      results.push(estimatePage(pages,index,speed))
      if(++index<pages.count)timer=setTimeout(measure,16)
      else times.value=results
    }catch{unavailable.value=true}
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
      <span v-if="pages.count>1 && times[index]">Стр. {{index+1}} <b>{{approximate(times[index].seconds)}}</b></span>
      <button v-if="hand&&doc" @click="review=true" aria-haspopup="dialog">Ускорить мой почерк</button>
    </template>
    <span v-else>{{unavailable?'Нет оценки времени':'Считаем время…'}}</span>
  </span>
  <SpeedReview v-if="review&&doc&&hand" :doc="doc" :hand="hand" :bed="bed" :times="times" @close="review=false" @apply="emit('apply',$event);review=false"/>
</template>
<style scoped>
.estimate button{font-size:inherit;color:var(--accent);background:var(--tint);padding:4px 8px;border-radius:7px;font-weight:600}
.estimate{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:.82rem;color:var(--muted);font-variant-numeric:tabular-nums}
.estimate .icon,.estimate b{color:var(--accent)}
.estimate span+span{border-left:1px solid var(--line);padding-left:8px}
</style>
