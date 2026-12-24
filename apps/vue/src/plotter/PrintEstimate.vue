<script setup lang="ts">
import type {DocumentPages} from '../rendering/document-layout'
import {usePrintEstimate} from './print-estimate'
import {approximate} from './timing'
import Icon from '../components/Icon.vue'

const props=defineProps<{pages:DocumentPages;index:number}>()
const {times,total,unavailable,hint}=usePrintEstimate(()=>props.pages)
</script>
<template>
  <span class="estimate" :title="hint">
    <Icon name="clock"/>
    <template v-if="total">
      <span>{{pages.count>1?'Весь документ':'Печать'}} <b>{{approximate(total)}}</b></span>
      <span v-if="pages.count>1 && times[index]">Стр. {{index+1}} <b>{{approximate(times[index].seconds)}}</b></span>
    </template>
    <span v-else>{{unavailable?'Нет оценки времени':'Считаем время…'}}</span>
  </span>
</template>
<style scoped>
.estimate{display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:.82rem;color:var(--muted);font-variant-numeric:tabular-nums}
.estimate .icon,.estimate b{color:var(--accent)}
.estimate span+span{border-left:1px solid var(--line);padding-left:8px}
</style>
