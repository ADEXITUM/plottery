<script setup lang="ts">
import {computed} from 'vue'
import type {LetterDocument,PaperMargins} from '../data/model'
import {size,setTextMargins} from '../data/notebook-paper'
import {lineBoxHeight,paperMargins} from '../rendering/margins'
import {placeSpread} from '../plotter/notebook-layout'
import {defaultBed} from '../plotter/bed'
import type {BedProfile} from '../data/model'
import {mm} from './paper-labels'
const props=defineProps<{doc:LetterDocument;bed?:BedProfile;effective?:PaperMargins;open?:boolean}>()
const sheet=computed(()=>size(props.doc))
const margins=computed(()=>paperMargins(props.doc,sheet.value.w,sheet.value.h))
const labels={left:'Слева',right:'Справа',top:'Сверху',bottom:'Снизу'}
function limit(k:keyof PaperMargins) {
  const other={left:'right',right:'left',top:'bottom',bottom:'top'} as const
  return (k==='left'||k==='right'?sheet.value.w-24:sheet.value.h-lineBoxHeight)-margins.value[other[k]]
}
function change(k:keyof PaperMargins,event:Event) {
  const input=event.target as HTMLInputElement,v=input.valueAsNumber
  if(Number.isFinite(v)) {
    const value=Math.max(0,Math.min(limit(k),v)),s=props.doc.spread
    if(s) placeSpread(props.doc,props.bed??defaultBed,s.side,{sideMargins:{...s.sideMargins,[s.side]:{...s.sideMargins?.[s.side],[k]:value}}})
    else setTextMargins(props.doc,{...margins.value,[k]:value})
  }
  input.value=String(margins.value[k])
}
function reset() {
  const s=props.doc.spread
  if(s) placeSpread(props.doc,props.bed??defaultBed,s.side,{sideMargins:{...s.sideMargins,[s.side]:undefined}})
  else setTextMargins(props.doc)
}
</script>
<template><details class="paper-margins" :open="open"><summary>Поля текста</summary>
  <div class="dimension-pair"><label v-for="(label,k) of labels" :key="k" class="field">{{label}}, мм
    <input type="number" min="0" :max="limit(k)" step=".5" :value="margins[k]" @change="change(k,$event)">
    <small v-if="effective&&effective[k]>margins[k]" class="meta">На листе {{mm(effective[k])}} мм</small>
  </label></div>
  <button class="link-btn" @click="reset">Стандартные поля</button>
</details></template>

<style scoped>
.dimension-pair {align-items:start}
.dimension-pair .field {align-content:start;grid-template-rows:auto auto auto}
</style>
