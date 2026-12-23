<script setup lang="ts">
import {computed,ref} from 'vue'
import type {Daily} from './model'
const props=defineProps<{days:Daily[]}>()
const metrics={studio:'Проба',printed:'Печать',paid:'Покупка'}
const metric=ref<keyof typeof metrics>('studio')
const focus=ref<number>()
const dates=new Intl.DateTimeFormat('ru',{timeZone:'UTC',day:'numeric',month:'short'})
const max=computed(()=>Math.max(1,...props.days.map(d=>d[metric.value])))
const empty=computed(()=>props.days.every(d=>!d[metric.value]))
const current=computed(()=>props.days[focus.value??props.days.length-1])
function select(event:Event){focus.value=(event.target as HTMLInputElement).valueAsNumber}
</script>

<template>
  <section class="activity" aria-labelledby="daily-title">
    <header><h3 id="daily-title">По дням</h3>
      <div role="group" aria-label="Дневная статистика">
        <button v-for="(label,key) in metrics" :key="key" :aria-pressed="metric===key" @click="metric=key">{{label}}</button>
      </div>
    </header>
    <p v-if="empty" class="empty">За 30 дней пока нет данных по этому этапу.</p>
    <template v-else>
    <output aria-live="polite">{{dates.format(current.at)}} · {{metrics[metric]}} · {{current[metric]}}</output>
    <div class="bars" @pointerleave="focus=undefined" @pointermove="focus=Math.min(days.length-1,Math.max(0,Math.floor($event.offsetX*days.length/($event.currentTarget as HTMLElement).clientWidth)))">
      <div class="bucket" v-for="(day,i) in days" :key="day.at" :class="{active:day===current}" aria-hidden="true">
        <i :style="{height:100*day[metric]/max+'%',transitionDelay:i*7+'ms',animationDelay:i*9+'ms'}"/>
      </div>
      <input type="range" min="0" :max="days.length-1" :value="focus??days.length-1" aria-label="День на графике"
        :aria-valuetext="dates.format(current.at)+', '+metrics[metric]+' '+current[metric]" @input="select"/>
    </div>
    <div class="labels" aria-hidden="true"><span v-for="i in [0,10,20,29]" :key="i">{{dates.format(days[i].at)}}</span></div>
    </template>
  </section>
</template>

<style scoped>
.activity{border-top:1px solid var(--line);padding-top:15px;margin-top:17px}
.empty{display:grid;place-items:center;min-height:135px;text-align:center;background:var(--board);color:var(--muted);margin-top:13px;border-radius:10px;font-size:.85rem;padding:14px}
header,.labels{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
h3{font-size:.97rem}
button{padding:6px 9px;border-radius:7px;color:var(--muted);font-size:.79rem;font-weight:650}
button[aria-pressed=true]{color:var(--accent);background:var(--tint)}
output{display:block;font-size:.84rem;margin:8px 0;color:var(--accent)}
.bars{display:flex;position:relative;height:94px;background:repeating-linear-gradient(to top,var(--line) 0 1px,transparent 1px 33.33%)}
.bucket{display:flex;align-items:flex-end;flex:1;padding:0 .4%;pointer-events:none}
.bucket.active{background:var(--tint)}
i{display:block;width:100%;transform-origin:bottom;background:linear-gradient(#77ecda,#498cd0);border-radius:4px 4px 0 0;transition:height .38s ease;animation:rise .45s ease both}
.active i{background:var(--accent)}
input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:crosshair}
.bars:focus-within{outline:2px solid var(--accent);outline-offset:4px}
.labels{color:var(--muted);font-size:.76rem;margin-top:7px}
@keyframes rise{from{transform:scaleY(0)}}
@media(prefers-reduced-motion:reduce){i{animation:none;transition:none}}
</style>
