<script setup lang="ts">
import {computed} from 'vue'
import type {LetterDocument,PaperMargins} from '../data/model'
import {size} from '../rendering/pages'
import {paperMargins} from '../rendering/margins'
const props=defineProps<{doc:LetterDocument}>()
const sheet=computed(()=>size(props.doc))
const margins=computed(()=>paperMargins(props.doc,sheet.value.w,sheet.value.h))
const labels={left:'Слева',right:'Справа',top:'Сверху',bottom:'Снизу'}
function limit(k:keyof PaperMargins) {
  const other={left:'right',right:'left',top:'bottom',bottom:'top'} as const
  return (k==='left'||k==='right'?sheet.value.w:sheet.value.h)-24-margins.value[other[k]]
}
function change(k:keyof PaperMargins,event:Event) {
  const input=event.target as HTMLInputElement,v=input.valueAsNumber
  if(Number.isFinite(v)) props.doc.margins={...margins.value,[k]:Math.max(0,Math.min(limit(k),v))}
  input.value=String(margins.value[k])
}
</script>
<template><details class="paper-margins"><summary>Поля текста</summary>
  <div class="dimension-pair"><label v-for="(label,k) of labels" :key="k" class="field">{{label}}, мм
    <input type="number" min="0" :max="limit(k)" step=".5" :value="margins[k]" @change="change(k,$event)">
  </label></div>
  <button class="link-btn" @click="delete doc.margins">Стандартные поля</button>
</details></template>
