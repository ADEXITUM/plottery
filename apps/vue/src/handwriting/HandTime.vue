<script setup lang="ts">
import {shallowRef,ref,watch} from 'vue'
import {printSpeed} from '../plotter/print-speed'
import {duration} from '../plotter/timing'
import type {RenderHand} from './engine'
import {measureHand,moreConnected,sampleText} from './hand-time'

const props=defineProps<{hand:RenderHand;undo:boolean}>()
const emit=defineEmits<{faster:[patch:ReturnType<typeof moreConnected>['patch']];restore:[]}>()
const current=shallowRef<ReturnType<typeof measureHand>>()
const offer=shallowRef<ReturnType<typeof moreConnected>&{seconds:number}>()
const unavailable=ref(false)
watch([()=>props.hand,printSpeed],([hand,speed],_,cleanup)=>{
  current.value=offer.value=undefined
  unavailable.value=false
  const timer=setTimeout(()=>{
    try{
      const now=measureHand(hand,speed)
      current.value=now
      if(props.undo)return
      const proposal=moreConnected(hand)
      if(hand.joins===100&&!proposal.changed.length)return
      const alt=measureHand({...hand,...proposal.patch},speed)
      if(alt.lifts<now.lifts&&now.seconds-alt.seconds>=5)offer.value={...proposal,seconds:now.seconds-alt.seconds}
    }catch{unavailable.value=!current.value}
  },250)
  cleanup(()=>clearTimeout(timer))
},{immediate:true})
</script>

<template>
  <section class="hand-time" aria-label="Прогноз печати почерка">
    <div class="time-row">
      <details>
        <summary>Абзац · {{sampleText.length}} знаков</summary>
        <p>{{sampleText}}</p>
        <p>А4, масштаб 75%, {{printSpeed==='fast'?'быстрая':'обычная'}} скорость, ход пера 5 мм. На бумаге время может отличаться.</p>
      </details>
      <b aria-live="polite">{{current?'≈ '+duration(current.seconds):unavailable?'Нет оценки':'Считаем…'}}</b>
    </div>
    <template v-if="current">
      <p>Подъёмов пера — {{current.lifts}}. На движение вверх и вниз уйдёт {{duration(current.verticalSeconds)}} <strong :class="{notice:current.verticalSeconds>current.seconds*.5}">({{Math.round(100*current.verticalSeconds/current.seconds)}}% времени)</strong>.</p>
      <p v-if="current.verticalSeconds>current.seconds*.5&&!offer&&!undo" class="notice">Больше половины времени уходит на отрывы. Попробуйте буквы с выходом к следующей.</p>
      <template v-if="offer">
        <button class="link-btn" @click="emit('faster',offer.patch)">Попробовать связнее · быстрее на {{duration(offer.seconds)}}</button>
        <p>Связность 100%<template v-if="offer.changed.length"> и новые формы для {{offer.changed.join(', ')}}</template>. Выбранные вручную буквы сохранятся.</p>
      </template>
    </template>
    <p>Для готового текста откройте вкладку «Почерк» и нажмите «Подобрать быстрый почерк». Даже при связности 100% отдельные буквы могут разрывать слово.</p>
    <button v-if="undo" class="link-btn" @click="emit('restore')">Отменить ускорение</button>
  </section>
</template>

<style scoped>
.hand-time{margin:12px 0;padding:12px 14px;border-radius:12px;background:var(--bg);font-size:.84rem;line-height:1.4}
.time-row{display:flex;align-items:baseline;justify-content:space-between;gap:6px;flex-wrap:wrap}
summary{cursor:pointer;font-weight:600}
details[open]{flex-basis:100%}
b{font-variant-numeric:tabular-nums;white-space:nowrap}
p{margin:5px 0 0;color:var(--muted)}
.notice{color:var(--text);font-weight:600}
.hand-time .link-btn{margin:8px 0 0;padding:6px 9px;text-align:left;white-space:normal;font-size:inherit}
</style>
