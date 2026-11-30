<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch,watchEffect} from 'vue'
import type {ClampEdge,GridDirection,LetterDocument,PaperMargins,PointMm,Records} from '../data/model'
import type {DocumentPages} from '../rendering/document-layout'
import {asBlob,rowY,size} from '../rendering/pages'
import {basename,saveBlob} from '../rendering/exports'
import {ascender,paperMargins} from '../rendering/margins'
import {bed,stand,standardClamp,centered,clampStrip,contains,fitMargins,freeArea,inkBounds,onBed,placementProblem,observeDirection,trialPoints,firstLineOnRuler,marginsAtRulerPoint,sheetTransform,fromCarriageCorner,notebookStart,rulerOffset,type Rect} from './bed'
import {cornerSvg} from './bed-export'
import {sheetJob} from './sheet-job'
import RulerCalibration from './RulerCalibration.vue'

const props=defineProps<{doc:LetterDocument;user:Records['user'];pages:DocumentPages;index:number}>()
const emit=defineEmits<{close:[]}>()
const modal=ref<HTMLDialogElement>(),ink=ref<SVGGElement>(),bounds=shallowRef<Rect>()
const tab=ref<'sheet'|'trial'|'ruler'>('sheet')
const profile=computed(()=>props.user.bed??standardClamp),free=computed(()=>freeArea(profile.value)),strip=computed(()=>clampStrip(profile.value))
const sheet=computed(()=>size(props.doc)),placement=computed(()=>props.doc.bedPlacement??centered(sheet.value))
const margins=computed(()=>paperMargins(props.doc,sheet.value.w,sheet.value.h))
const localStart=computed(()=>({x:margins.value.left,y:rowY(0,props.doc)}))
const start=computed(()=>firstLineOnRuler(sheet.value,placement.value,localStart.value))
const enteringStart=computed(()=>placement.value.anchor==='firstLine')
const reading=computed(()=>enteringStart.value?start.value:placement.value)
const placementError=ref('')
const offset=computed(()=>rulerOffset(profile.value))
const cornerStart=computed(()=>offset.value&&fromCarriageCorner(start.value,offset.value))
const paperRect=computed(()=>onBed({x:0,y:0,...sheet.value},sheet.value,placement.value))
const gridRect={x:0,y:0,...bed}
const problem=computed(()=>placementProblem(bounds.value,sheet.value,placement.value,profile.value))
const sheetReady=computed(()=>!problem.value&&!props.pages.issues.length&&!props.pages.absent.length)
const canExport=computed(()=>!!offset.value&&sheetReady.value)
const fitted=computed(()=>fitMargins(sheet.value,placement.value,free.value,margins.value))
const canFit=computed(()=>fitted.value&&Object.entries(fitted.value).some(([k,v])=>v!==margins.value[k as keyof PaperMargins]))
const transform=computed(()=>sheetTransform(sheet.value,placement.value))
const viewBox=computed(()=>{
  const r=tab.value==='sheet'?paperRect.value:gridRect,pad=8
  const home=tab.value==='ruler'&&offset.value?{x:-offset.value.x,y:-offset.value.y}:{x:0,y:0}
  const x=Math.min(0,r.x,home.x)-pad,y=Math.min(0,r.y,home.y)-pad
  return [x,y,Math.max(bed.w,r.x+r.w,home.x)+pad-x,Math.max(bed.h,r.y+r.h,home.y)+pad-y].join(' ')
})
function setOffset(value?:PointMm) {props.user.bed={...profile.value,rulerOffset:value??null}}
function changeAnchor(e:Event) {
  const anchor=(e.target as HTMLSelectElement).value==='firstLine'?'firstLine':undefined
  props.doc.bedPlacement={...placement.value,anchor}
  placementError.value=''
}
function useNotebookMark() {
  const p={x:0,y:0,rotated:false,anchor:'firstLine'} as const
  const m=marginsAtRulerPoint(sheet.value,p,notebookStart,margins.value,ascender)
  if(!m) {placementError.value='С выбранными полями отметка не оставляет места для письма.';return}
  props.doc.bedPlacement=p;props.doc.margins=m;placementError.value='';tab.value='sheet'
}
function exportPlaced() {
  if(!canExport.value||!offset.value) return
  const svg=cornerSvg(props.pages,props.index,sheet.value,placement.value,profile.value)
  saveBlob(asBlob(svg),basename(props.doc)+'-стол-'+String(props.index+1).padStart(3,'0')+'.svg')
}
const jobNotice=ref('')
function downloadJob() {
  if(!ink.value||!sheetReady.value) return
  try {
    const job=sheetJob(ink.value,profile.value)
    saveBlob(new Blob([JSON.stringify(job)],{type:'application/json'}),basename(props.doc)+'-'+(props.index+1)+'.plottery.json')
    jobNotice.value='Штрихов в задании: '+job.strokes.length+'. Откройте файл через plottery-sheet.cmd.'
  } catch(e) { jobNotice.value=e instanceof Error?e.message:'Не удалось сохранить задание.' }
}
function setEdge(e:Event) {props.user.bed={...profile.value,edge:(e.target as HTMLSelectElement).value as ClampEdge}}
function number(e:Event,previous:number,min:number,max:number) {
  const el=e.target as HTMLInputElement
  const v=Number.isFinite(el.valueAsNumber)?Math.min(max,Math.max(min,Math.round(el.valueAsNumber*10)/10)):previous
  el.value=String(v);return v
}
function setDepth(e:Event) {props.user.bed={...profile.value,depth:number(e,profile.value.depth,1,100)}}
function move(k:'x'|'y',e:Event) {
  const v=number(e,reading.value[k],-300,300)
  placementError.value=''
  if(!enteringStart.value) {props.doc.bedPlacement={...placement.value,[k]:v};return}
  const m=marginsAtRulerPoint(sheet.value,placement.value,{...start.value,[k]:v},margins.value,ascender)
  if(m) props.doc.margins=m
  else {
    const input=e.target as HTMLInputElement
    placementError.value='Точка вне области письма. Проверьте положение листа и поля.'
    input.value=String(mm(start.value[k]))
  }
}
function rotate() {
  props.doc.bedPlacement={...centered(sheet.value,!placement.value.rotated),anchor:placement.value.anchor}
  placementError.value=''
}
const mm=(n:number)=>Number(n.toFixed(2))
function fit() {if(fitted.value) props.doc.margins=fitted.value}
watchEffect(()=>{
  if(!ink.value) return
  ink.value.replaceChildren(props.pages.flow(props.index))
  bounds.value=inkBounds(ink.value)
},{flush:'post'})

// A visual rehearsal in bed coordinates, independent of the serial agent.
const trial=ref<'square'|'x'|'y'>('square'),progress=ref(0),playing=ref(false)
const directions:Record<GridDirection,string>={right:'Вправо',left:'Влево',up:'Вверх',down:'Вниз'}
const axes=['x','y'] as const
const points=computed(()=>trialPoints(trial.value,profile.value.axes))
function recordDirection(axis:'x'|'y',event:Event) {
  const direction=(event.target as HTMLSelectElement).value as GridDirection|''
  props.user.bed=observeDirection(profile.value,axis,direction)
  stop()
}
const path=computed(()=>points.value.map(p=>p.join(',')).join(' '))
const cursor=computed(()=>{
  const ps=points.value,t=progress.value*(ps.length-1),i=Math.min(ps.length-2,Math.floor(t)),f=t-i
  return {x:ps[i][0]+(ps[i+1][0]-ps[i][0])*f,y:ps[i][1]+(ps[i+1][1]-ps[i][1])*f}
})
let frame=0
function stop(){cancelAnimationFrame(frame);playing.value=false;progress.value=0}
function play(){
  stop();playing.value=true
  const began=performance.now(),duration=trial.value==='square'?4800:1600
  function tick(now:number) {
    progress.value=Math.min(1,(now-began)/duration)
    if(progress.value<1) frame=requestAnimationFrame(tick)
    else playing.value=false
  }
  frame=requestAnimationFrame(tick)
}
watch([trial,tab],stop)
onMounted(async()=>{modal.value!.showModal();await nextTick();if(ink.value) bounds.value=inkBounds(ink.value)})
onBeforeUnmount(stop)
const edges={left:'Слева',right:'Справа',top:'Сверху',bottom:'Снизу',none:'Зажим снят'}
</script>
<template><dialog ref="modal" class="bed-dialog" aria-labelledby="bed-title" @cancel.prevent="emit('close')">
  <header class="welcome-head"><h2 id="bed-title">Стол плоттера</h2><button class="dismiss" aria-label="Закрыть схему стола" @click="emit('close')">×</button></header>
  <div class="bed-tabs section-switch" role="group" aria-label="Вид стола">
    <button :aria-pressed="tab==='sheet'" @click="tab='sheet'">Лист на столе</button><button :aria-pressed="tab==='trial'" @click="tab='trial'">Сухой прогон</button><button :aria-pressed="tab==='ruler'" @click="tab='ruler'">Линейка</button>
  </div>
  <div class="bed-content">
    <figure><svg class="bed-map" :viewBox="viewBox" role="img" :aria-label="tab==='sheet'?'Размещение листа и штрихов на сетке':tab==='trial'?'План сухого прогона на сетке':'Ориентир держателя и ноль линейки'">
      <defs><pattern id="bed-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" stroke="#89a2a2" fill="none" stroke-width=".35"/></pattern>
        <pattern id="bed-clip" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#f5d2be"/><path d="M-1 1l2 -2M0 4l4 -4M3 5l2 -2" stroke="#b75734" stroke-width=".5"/></pattern></defs>
      <rect width="210" height="300" fill="#dae5e2"/>
      <rect v-if="tab==='sheet'" :x="paperRect.x" :y="paperRect.y" :width="paperRect.w" :height="paperRect.h" fill="white" stroke="#668389" stroke-width=".8"/>
      <rect width="210" height="300" fill="url(#bed-grid)" stroke="#667e7b" stroke-width=".7"/>
      <g v-if="tab==='sheet'" :transform="transform">
        <rect :x="margins.left" :y="margins.top" :width="sheet.w-margins.left-margins.right" :height="sheet.h-margins.top-margins.bottom" fill="none" stroke="#378488" stroke-dasharray="2 1.5" stroke-width=".6"/>
        <g ref="ink" stroke="#223d60" fill="none" data-bed-ink=""></g>
      </g>
      <rect data-bed-stand="" :width="stand.w" :height="stand.h" fill="#aa6568" fill-opacity=".5" />
      <rect v-if="strip" data-bed-clamp="" :x="strip.x" :y="strip.y" :width="strip.w" :height="strip.h" fill="url(#bed-clip)" fill-opacity=".75" stroke="#a74625" stroke-width=".4"/>
      <g v-if="tab==='sheet'" :transform="'translate('+start.x+' '+start.y+')'" data-line-start><path d="M-3 0H3M0 -3V3" stroke="white" stroke-width="1.7"/><path d="M-3 0H3M0 -3V3" stroke="#a93543" stroke-width=".75"/></g>
      <g v-if="tab==='ruler'">
        <path v-if="offset" :d="'M'+(-offset.x)+' '+(-offset.y)+'V0H0'" fill="none" stroke="#70579c" stroke-width="1" stroke-dasharray="2 1"/>
        <circle v-if="offset" :cx="-offset.x" :cy="-offset.y" r="2.3" fill="#70579c"/>
        <path d="M-3 0H3M0 -3V3" stroke="#a93543" stroke-width="1"/>
      </g>
      <g v-if="tab==='trial'"><polyline :points="path" fill="none" stroke="#087b70" stroke-width="1.2"/><circle :cx="cursor.x" :cy="cursor.y" r="2.3" fill="#9c382b"/></g>
    </svg><figcaption>{{tab==='ruler'?'Крест — ноль сетки, точка — ориентир держателя':tab==='sheet'?'Крест — начало первой строки · клетка 10 мм':'210 × 300 мм · клетка 10 мм'}}</figcaption></figure>
    <section class="bed-controls">
      <template v-if="tab!=='ruler'">
      <div class="dimension-pair"><label class="field">Зажим<select :value="profile.edge" @change="setEdge"><option v-for="(label,k) of edges" :key="k" :value="k">{{label}}</option></select></label>
        <label v-if="profile.edge!=='none'" class="field">Выступ, мм<input type="number" min="1" max="100" step=".1" :value="profile.depth" @change="setDepth"></label></div>
      <p class="bed-free">Свободно по сетке <strong>{{free.w}} × {{free.h}} мм</strong></p>
      <p class="meta">Подставка занимает первые 20 мм слева по сетке даже при снятом зажиме.</p>
      </template>
      <RulerCalibration v-if="tab==='ruler'" :offset="offset" :default-measurement="profile.rulerOffset===undefined" @save="setOffset" @clear="setOffset()" @restore="user.bed={...profile,rulerOffset:undefined}"/>
      <template v-else-if="tab==='sheet'">
        <h3>{{doc.format.toUpperCase()}} · лист {{index+1}}</h3>
        <label class="field">Что выставить по линейке<select :value="placement.anchor??'paper'" @change="changeAnchor"><option value="paper">Угол листа</option><option value="firstLine">Начало первой строки</option></select></label>
        <p class="meta">{{enteringStart?'Укажите левый край первой строки. Поля текста подстроятся под эту точку.':'Отсчёт от верхнего левого угла сетки. Пунктир показывает поля текста.'}}</p>
        <div class="dimension-pair"><label class="field">От левого края, мм<input type="number" step=".1" :value="mm(reading.x)" @change="move('x',$event)"></label>
          <label class="field">От верха, мм<input type="number" step=".1" :value="mm(reading.y)" @change="move('y',$event)"></label></div>
        <button v-if="enteringStart" class="link-btn" @click="useNotebookMark">Лист от нуля, строка на {{notebookStart.x}} × {{notebookStart.y}} мм</button>
        <p v-if="placementError" class="warning" role="alert">{{placementError}}</p>
        <p v-if="cornerStart" class="meta" data-corner-start>Начало строки от угла каретки: X {{mm(cornerStart.x)}} · Y {{mm(cornerStart.y)}} мм</p>
        <button v-else class="link-btn" @click="tab='ruler'">Привязать линейку к каретке</button>
        <label class="check"><input type="checkbox" :checked="placement.rotated" @change="rotate">Повернуть на 90°</label>
        <button class="link-btn" @click="delete doc.bedPlacement;placementError=''">Центрировать автоматически</button>
        <p class="bed-result" :class="{warning:bounds&&problem}" role="status">
          {{problem || 'Штрихи помещаются в свободную часть сетки.'}}
        </p>
        <p v-if="!contains(gridRect,paperRect)" class="meta">Часть листа выступает за размеченный стол.</p>
        <button v-if="canFit&&!enteringStart" class="quiet" @click="fit">Подогнать поля под стол</button>
        <button v-if="offset" class="quiet" :disabled="!canExport" @click="exportPlaced">SVG от угла каретки</button>
        <button class="primary" :disabled="!sheetReady" @click="downloadJob">Сохранить задание для плоттера</button>
        <p v-if="jobNotice" class="meta" role="status">{{jobNotice}}</p>
        <details class="bed-notebook"><summary>Как уложить тетрадь на BtWriter</summary><p>По инструкции на столе положите на сетку 3–5 листов со страницы, где будете писать. Нижнюю часть тетради заведите под площадку, остальную разложите за пределами станка.</p></details>
      </template>
      <template v-else>
        <label class="field">Проба<select v-model="trial"><option value="x">Ось X · 2 мм и возврат</option><option value="y">Ось Y · 2 мм и возврат</option><option value="square">Квадрат 20 × 20 мм</option></select></label>
        <p class="bed-result">Показ начинается в 10 клетках вправо и 15 вниз от верхнего левого угла.</p>
        <button class="quiet" @click="playing?stop():play()">{{playing?'Остановить показ':'Показать путь на экране'}}</button>
        <p class="meta">{{profile.axes?.x&&profile.axes?.y?'Путь показан по записанным направлениям обеих осей.':profile.axes?.x||profile.axes?.y?'Направление второй оси условное до проверки.':'По замерам на BtWriter шаг +X идёт вправо, +Y — вниз при зажиме слева.'}} Физическую пробу выполняет локальный агент с пустым держателем.</p>
        <details class="bed-notebook"><summary>Записать направления осей</summary><p>Укажите, куда пошёл пустой держатель при первом шаге по каждой оси. Смотрите на стол как на книжный A4 с зажимом слева.</p>
          <div class="dimension-pair"><label v-for="axis of axes" :key="axis" class="field">Шаг +{{axis.toUpperCase()}}
            <select :value="profile.axes?.[axis]??''" @change="recordDirection(axis,$event)"><option value="">Ещё не проверен</option><option v-for="(label,k) of directions" :key="k" :value="k">{{label}}</option></select></label></div>
        </details>
      </template>
    </section>
  </div>
</dialog></template>
