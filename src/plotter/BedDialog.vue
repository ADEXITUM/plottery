<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch,watchEffect} from 'vue'
import type {ClampEdge,GridDirection,LetterDocument,PaperMargins,PointMm,Records} from '../data/model'
import type {DocumentPages} from '../rendering/document-layout'
import {asBlob,rowY,size,rulingStep} from '../rendering/pages'
import {basename,saveBlob} from '../rendering/exports'
import {paperMargins} from '../rendering/margins'
import {bed,stand,defaultBed,centered,clampStrip,contains,fitMargins,freeArea,inkBounds,onBed,placementProblem,observeDirection,trialPoints,firstLineOnRuler,marginsAtRulerPoint,sheetTransform,fromCarriageCorner,notebookStart,notebookMargins,notebookPlacement,rulerOffset,type Rect} from './bed'
import {cornerSvg,setPlotterInk} from './bed-export'
import {sheetJob} from './sheet-job'
import RulerCalibration from './RulerCalibration.vue'
import {notebookRedLineX,topReach,upperRightPark,upperRightStop} from './bed'
import {placeSpread} from './notebook-layout'
import {notebookRedField,notebookSide,pageGrid,printOffset,redMargin,selectedNotebook,setTextMargins} from '../data/notebook-paper'
import FirstNotebookPage from '../editor/FirstNotebookPage.vue'
import DesktopControls from './DesktopControls.vue'
import PrintStatus from './PrintStatus.vue'
import {desktop,plotter} from './desktop'
import NotebookPlacementGuide from './NotebookPlacementGuide.vue'

const props=defineProps<{doc:LetterDocument;user:Records['user'];pages:DocumentPages;index:number;printing?:boolean}>()
const emit=defineEmits<{close:[];turn:[index:number];started:[]}>()
const modal=ref<HTMLDialogElement>(),heading=ref<HTMLHeadingElement>(),backToPrint=ref<HTMLButtonElement>(),ink=ref<SVGGElement>(),bounds=shallowRef<Rect>()
const tab=ref<'sheet'|'trial'|'ruler'|'manual'|'guide'>(props.printing?'manual':'sheet')
const showSheet=computed(()=>tab.value==='sheet'||(tab.value==='manual'&&!!desktop))
const profile=computed(()=>props.user.bed??defaultBed),free=computed(()=>freeArea(profile.value)),strip=computed(()=>clampStrip(profile.value))
const pageDoc=computed(()=>props.pages.paper(props.index))
const redField=computed(()=>notebookRedField(pageDoc.value))
const paperProfile=computed(()=>selectedNotebook(props.doc,props.user.notebooks))
const sheet=computed(()=>size(pageDoc.value)),placement=computed(()=>pageDoc.value.bedPlacement??centered(sheet.value))
const margins=computed(()=>paperMargins(pageDoc.value,sheet.value.w,sheet.value.h))
const localStart=computed(()=>({x:margins.value.left,y:rowY(0,pageDoc.value)}))
const start=computed(()=>{
  const page=pageDoc.value
  const delta=page.format==='notebook'?printOffset(page,page.firstPageSide??'left'):{x:0,y:0}
  return firstLineOnRuler(sheet.value,placement.value,{x:localStart.value.x+delta.x,y:localStart.value.y+delta.y})
})
const enteringStart=computed(()=>placement.value.anchor==='firstLine')
const reading=computed(()=>enteringStart.value?start.value:placement.value)
const placementError=ref('')
const offset=computed(()=>rulerOffset(profile.value))
const cornerStart=computed(()=>offset.value&&fromCarriageCorner(start.value,offset.value))
const paperRect=computed(()=>onBed({x:0,y:0,...sheet.value},sheet.value,placement.value))
const gridRect={x:0,y:0,...bed}
const pageSide=computed(()=>props.doc.format==='notebook'?notebookSide(props.doc,props.index):undefined)
const pageHeading=computed(()=>pageSide.value==='right'?'Правая страница':pageSide.value==='left'?'Левая страница':'Лист на столе')
const unreachableOuter=computed(()=>{
  const spread=pageDoc.value.spread
  if(!spread)return 0
  const sheet=paperRect.value,area=free.value
  const width=spread.side==='upper'?area.y-sheet.y:sheet.y+sheet.h-area.y-area.h
  return width>spread.outerMargin?Math.round(width*10)/10:0
})
const contactFace=computed(()=>props.doc.notebookLayout==='upright'
  ? (pageSide.value==='right'?'upright-right':'upright-left')
  : placement.value.rotated&&placement.value.turn==='left'?pageDoc.value.spread?.side:undefined)
const editingFirst=ref(false)
const plotterBusy=computed(()=>!!plotter.value?.busy)
const settingReference=computed(()=>props.printing&&tab.value==='manual'&&!!plotter.value?.port&&!plotter.value.bound)
const penPosition=computed(()=>plotter.value?.bound?{x:plotter.value.x,y:plotter.value.y}:upperRightStop)
const atParking=computed(()=>plotter.value?.bound&&!plotterBusy.value&&penPosition.value.x===upperRightPark.x&&penPosition.value.y===upperRightPark.y)
const penNote=computed(()=>!plotter.value?.bound?'Исходная точка ручки — верхний правый упор':
  plotterBusy.value?'Плоттер выполняет перемещение':atParking.value?'Парковка · 13 мм влево и 8 мм вниз от упора':'Положение ручки по данным контроллера')
const guidePen=computed(()=>settingReference.value&&!plotterBusy.value)
const fieldInset=1.5
const redLineX=computed(()=>{
  const side=notebookSide(props.doc,props.index),outer=redMargin(pageDoc.value,side)
  return paperRect.value.x+(side==='left'?outer:sheet.value.w-outer)
})
function setRedLine(e:Event) {
  const left=paperRect.value.x,right=left+sheet.value.w
  const x=number(e,redLineX.value,left,right)
  props.doc.redMarginMm=notebookSide(props.doc,props.index)==='left'?x-left:right-x
}
const problem=computed(()=>placementProblem(bounds.value,sheet.value,placement.value,profile.value,pageDoc.value))
const sheetReady=computed(()=>!problem.value&&!props.pages.issues.length&&!props.pages.absent.length)
const canExport=computed(()=>!!offset.value&&sheetReady.value)
const fitted=computed(()=>fitMargins(sheet.value,placement.value,free.value,margins.value))
const canFit=computed(()=>fitted.value&&Object.entries(fitted.value).some(([k,v])=>
  (!pageGrid(pageDoc.value)||k==='left'||k==='right')&&v!==margins.value[k as keyof PaperMargins]))
const transform=computed(()=>sheetTransform(sheet.value,placement.value))
const viewBox=computed(()=>{
  const r=showSheet.value?paperRect.value:gridRect,pad=8
  const home=tab.value==='ruler'&&offset.value?{x:-offset.value.x,y:-offset.value.y}:{x:0,y:0}
  const x=Math.min(0,r.x,home.x)-pad,y=Math.min(showSheet.value?upperRightStop.y-34:0,r.y,home.y)-pad
  return [x,y,Math.max(showSheet.value?upperRightStop.x+2:bed.w,r.x+r.w,home.x)+pad-x,Math.max(bed.h,r.y+r.h,home.y)+pad-y].join(' ')
})
function setOffset(value?:PointMm) {props.user.bed={...profile.value,rulerOffset:value??null}}
function placeNotebook() {
  const bedProfile={...profile.value}
  const custom=props.doc.format==='notebook'
  const first=custom?notebookSide(props.doc,0):'right'
  const outer=custom?redMargin(pageDoc.value,notebookSide(props.doc,props.index)):undefined
  const doc={...props.doc,format:'notebook' as const}
  if(!custom) {
    doc.orientation='portrait'
    doc.notebookSize={w:148,h:208.5}
    doc.ruling='grid'
  }
  const saved=custom?doc.margins:undefined
  const fields={...margins.value,right:saved?.right??Math.max(0,notebookPlacement.x+size(doc).w-notebookRedLineX+fieldInset),bottom:saved?.bottom??5}
  const gridTop=pageGrid(doc)?.top??0
  const m=notebookMargins(size(doc),bedProfile,fields,rulingStep(doc),gridTop)
  if(!m) {placementError.value='В этой укладке мало места для строки. Проверьте размеры листа и зажим.';return}
  props.user.bed=bedProfile
  Object.assign(props.doc,{format:doc.format,orientation:doc.orientation,notebookSize:doc.notebookSize,ruling:doc.ruling})
  const squared=doc.ruling==='grid'||doc.ruling==='dots'
  props.doc.bedPlacement={...notebookPlacement,y:(squared?30:0)-gridTop}
  props.doc.firstPageSide=first
  props.doc.redMarginMm=outer
  delete props.doc.spread
  props.doc.margins=m
  placementError.value=''
}
type Spread=NonNullable<LetterDocument['spread']>
function placeSide(side:Spread['side'],changes:Partial<Spread>={}) {
  const next={...pageDoc.value}
  if(!placeSpread(next,profile.value,side,changes)) {placementError.value='С этими замерами страница не помещается в доступной зоне.';return}
  const first=(side==='lower')===(props.index%2===0)?'left':'right'
  Object.assign(props.doc,{format:next.format,orientation:next.orientation,ruling:next.ruling,spread:next.spread,bedPlacement:next.bedPlacement,
    notebookSize:next.notebookSize,margins:next.margins,firstPageSide:first})
  placementError.value=''
}
function measureSide(key:'foldY'|'firstRuleX'|'outerMargin',e:Event,min:number,max:number) {
  const s=pageDoc.value.spread
  if(s) placeSide(s.side,{[key]:number(e,s[key],min,max)})
}
const spreadRedY=computed(()=>{
  const s=pageDoc.value.spread
  return s?s.foldY+(s.side==='upper'?-1:1)*(sheet.value.w-s.outerMargin):0
})
function setSpreadRed(e:Event) {
  const s=pageDoc.value.spread
  if(!s)return
  const sign=s.side==='upper'?-1:1
  const ends=[40,500].map(w=>s.foldY+sign*(w-s.outerMargin))
  const y=number(e,spreadRedY.value,Math.min(...ends),Math.max(...ends))
  const width=sign*(y-s.foldY)+s.outerMargin
  placeSide(s.side,{widths:{...s.widths,[s.side]:width}})
}
function changeAnchor(e:Event) {
  const anchor=(e.target as HTMLSelectElement).value==='firstLine'?'firstLine':undefined
  props.doc.bedPlacement={...placement.value,anchor}
  placementError.value=''
}
function useNotebookMark() {
  const p={x:0,y:0,rotated:false,anchor:'firstLine'} as const
  const m=marginsAtRulerPoint(sheet.value,p,notebookStart,margins.value)
  if(!m) {placementError.value='С выбранными полями отметка не оставляет места для письма.';return}
  props.doc.bedPlacement=p;props.doc.margins=m;delete props.doc.spread;placementError.value='';tab.value='sheet'
}
async function exportPlaced() {
  if(!canExport.value||!offset.value) return
  const svg=cornerSvg(props.pages,props.index,sheet.value,placement.value,profile.value)
  try {await saveBlob(asBlob(svg),basename(props.doc)+'-стол-'+String(props.index+1).padStart(3,'0')+'.svg')}
  catch(e){jobNotice.value=String(e)}
}
const jobNotice=ref('')
function currentJob() {
  if(!ink.value||!sheetReady.value)throw Error(problem.value||'Проверьте размещение листа.')
  return {...sheetJob(ink.value,profile.value,paperRect.value,contactFace.value,upperRightPark),
    page:{number:props.index+1,total:props.pages.count,side:contactFace.value?undefined:pageSide.value}}
}
// The preview cross and the USB request share the exact transformed stroke list.
const dialogReady=ref(false),preparedJob=shallowRef<ReturnType<typeof currentJob>>(),jobError=ref('')
watchEffect(()=>{
  preparedJob.value=undefined;jobError.value=''
  if(!dialogReady.value||!props.printing||tab.value!=='manual'||!ink.value||!bounds.value||!sheetReady.value)return
  try{preparedJob.value=currentJob()}catch(e){jobError.value=e instanceof Error?e.message:String(e)}
},{flush:'post'})
const marker=computed(()=>{
  if(settingReference.value)return
  if(!props.printing||tab.value!=='manual')return start.value
  const first=preparedJob.value?.strokes[0]?.[0]
  return first?{x:first[0],y:first[1]}:undefined
})
function printRequest() {
  if(!preparedJob.value)throw Error(jobError.value||'Нет штрихов для печати.')
  return JSON.stringify(preparedJob.value)
}
async function downloadJob() {
  if(!ink.value||!sheetReady.value) return
  try {
    const job=currentJob()
    if(!await saveBlob(new Blob([JSON.stringify(job)],{type:'application/json'}),basename(props.doc)+'-'+(props.index+1)+'.plottery.json'))return
    jobNotice.value='Задание сохранено. Страница '+(props.index+1)+' из '+props.pages.count+', штрихов '+job.strokes.length+'.'
  } catch(e) { jobNotice.value=e instanceof Error?e.message:'Не удалось сохранить задание.' }
}
function setEdge(e:Event) {
  const edge=(e.target as HTMLSelectElement).value as ClampEdge
  props.user.bed={...profile.value,edge,depth:edge==='none'?0:profile.value.depth||23,clampConfigured:true}
}
function number(e:Event,previous:number,min:number,max:number) {
  const el=e.target as HTMLInputElement
  const v=Number.isFinite(el.valueAsNumber)?Math.min(max,Math.max(min,Math.round(el.valueAsNumber*10)/10)):previous
  el.value=String(v);return v
}
function setDepth(e:Event) {props.user.bed={...profile.value,depth:number(e,profile.value.depth,1,100),clampConfigured:true}}
function move(k:'x'|'y',e:Event) {
  const v=number(e,reading.value[k],-300,300)
  placementError.value=''
  if(enteringStart.value&&pageGrid(pageDoc.value)) {
    const delta=v-start.value[k],s=pageDoc.value.spread
    if(s) placeSide(s.side,k==='x'?{firstRuleX:s.firstRuleX+delta}:{foldY:s.foldY+delta})
    else props.doc.bedPlacement={...placement.value,[k]:placement.value[k]+delta}
    return
  }
  if(!enteringStart.value) {
    const s=pageDoc.value.spread
    if(s&&placement.value.rotated&&placement.value.turn==='left') placeSide(s.side,k==='x'?{firstRuleX:s.firstRuleX+v-placement.value.x}:{foldY:s.foldY+v-placement.value.y})
    else props.doc.bedPlacement={...placement.value,[k]:v}
    return
  }
  const target=firstLineOnRuler(sheet.value,placement.value,localStart.value)
  target[k]+=v-start.value[k]
  const m=marginsAtRulerPoint(sheet.value,placement.value,target,margins.value)
  if(m) setTextMargins(props.doc,m)
  else {
    const input=e.target as HTMLInputElement
    placementError.value='Точка вне области письма. Проверьте положение листа и поля.'
    input.value=String(mm(start.value[k]))
  }
}
function rotate(e:Event) {
  const turn=(e.target as HTMLSelectElement).value
  props.doc.bedPlacement={...centered(sheet.value,turn!=='0'),turn:turn==='left'?'left':undefined,anchor:placement.value.anchor}
  delete props.doc.spread
  placementError.value=''
}
const mm=(n:number)=>Number(n.toFixed(2))
function fit() {
  if(!fitted.value)return
  const m=pageGrid(pageDoc.value)?{...margins.value,left:fitted.value.left,right:fitted.value.right}:fitted.value
  const s=pageDoc.value.spread
  if(s) placeSide(s.side,{sideMargins:{...s.sideMargins,[s.side]:m}})
  else setTextMargins(props.doc,m)
}
watchEffect(()=>{
  if(!ink.value) return
  setPlotterInk(ink.value,props.pages,props.index)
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
watch(tab,async()=>{
  await nextTick()
  if(!props.printing||!modal.value)return
  modal.value.scrollTop=0
  const target=backToPrint.value??heading.value
  target?.focus({preventScroll:true})
})
onMounted(async()=>{modal.value!.showModal();dialogReady.value=true;await nextTick();if(ink.value) bounds.value=inkBounds(ink.value)})
onBeforeUnmount(stop)
const edges={left:'Слева',right:'Справа',top:'Сверху',bottom:'Снизу',none:'Зажим снят'}
</script>
<template><dialog ref="modal" class="bed-dialog" aria-labelledby="bed-title" @cancel.prevent="emit('close')">
  <header class="welcome-head"><div><h2 ref="heading" id="bed-title" tabindex="-1">{{printing?'Печать на плоттере':'Стол плоттера'}}</h2><p v-if="printing" class="meta">{{doc.title||'Без названия'}} · Страница {{index+1}} из {{pages.count}}</p></div><button class="dismiss" aria-label="Закрыть схему стола" @click="emit('close')">×</button></header>
  <PrintStatus v-if="desktop&&tab!=='manual'&&(plotterBusy||plotter?.turnPage)" compact @resume="tab='manual'"/>
  <div v-if="tab!=='manual'&&printing" class="back-row print-back"><button ref="backToPrint" class="link-btn" @click="tab='manual'">← К печати</button></div>
  <div v-else-if="tab==='guide'" class="back-row"><button class="link-btn" @click="tab='sheet'">← К настройкам стола</button></div>
  <div v-if="tab!=='guide'&&(!printing||tab!=='manual')" class="tool-picker"><label class="field">Настройки стола
    <select v-model="tab"><option value="sheet">Размещение листа</option><option value="ruler">Замеры линейки</option><option value="trial">Проверка осей на экране</option></select></label>
  </div>
  <NotebookPlacementGuide v-if="tab==='guide'&&pageDoc.spread" :side="pageDoc.spread.side" :fold-y="pageDoc.spread.foldY" :first-rule-x="pageDoc.spread.firstRuleX" :by-edges="pageDoc.spread.alignToBody"/>
  <div v-else class="bed-content" :class="{'print-layout':printing&&tab==='manual'}">
    <div class="bed-preview"><figure><svg class="bed-map" :viewBox="viewBox" role="img" :aria-label="showSheet?'Размещение листа и штрихов на сетке':tab==='trial'?'План сухого прогона на сетке':'Ориентир кончика и ноль линейки'">
      <defs>
        <g id="bed-pen-shape" transform="rotate(-29)" stroke-linejoin="round" stroke-linecap="round">
          <path d="M0 0l-4-8v-18q0-3 3-3h2q3 0 3 3v18Z" fill="#178c83" stroke="#effcf9" stroke-width="2.4"/>
          <path d="M0 0l-4-8v-18q0-3 3-3h2q3 0 3 3v18Z" fill="#178c83" stroke="#163d42" stroke-width="1.2"/>
          <path d="M-4-8h8L0 0Z" fill="#dbeae8" stroke="#163d42" stroke-width="1.2"/>
          <path d="M-2-24v12" stroke="#9fe2d8" stroke-width="1.1"/>
          <path d="M1-25h4v8" fill="none" stroke="#163d42" stroke-width="1.6"/>
        </g>
        <pattern id="bed-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" stroke="#89a2a2" fill="none" stroke-width=".35"/></pattern>
        <pattern id="bed-clip" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#f5d2be"/><path d="M-1 1l2 -2M0 4l4 -4M3 5l2 -2" stroke="#b75734" stroke-width=".5"/></pattern></defs>
      <rect :width="bed.w" :height="bed.h" fill="#dae5e2"/>
      <rect v-if="showSheet" :x="paperRect.x" :y="paperRect.y" :width="paperRect.w" :height="paperRect.h" fill="white" stroke="#668389" stroke-width=".8"/>
      <rect :width="bed.w" :height="bed.h" fill="url(#bed-grid)" stroke="#667e7b" stroke-width=".7"/>
      <rect :x="stand.w" :width="bed.w-stand.w" :height="topReach" class="blind-zone"/>
      <rect data-bed-blind-left :width="stand.w" :height="stand.h" class="blind-zone"/>
      <rect v-if="strip" data-bed-clamp="" :x="strip.x" :y="strip.y" :width="strip.w" :height="strip.h" fill="url(#bed-clip)" fill-opacity=".75" stroke="#a74625" stroke-width=".4"/>
      <g v-if="showSheet" :transform="transform">
        <g v-if="redField&&redField.width>0" data-bed-red-field><title>Красное поле · {{redField.width}} мм</title>
          <rect :x="redField.side==='left'?0:redField.x" :y="redField.top" :width="redField.width" :height="redField.bottom-redField.top" fill="#e84c62" fill-opacity=".16"/>
          <line :x1="redField.x" :x2="redField.x" :y1="redField.top" :y2="redField.bottom" stroke="#bb3049" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
        </g>
        <rect :x="margins.left" :y="margins.top" :width="sheet.w-margins.left-margins.right" :height="sheet.h-margins.top-Math.max(margins.bottom,pageDoc.bedBottomInset??0)" fill="none" stroke="#378488" stroke-dasharray="2 1.5" stroke-width=".6"/>
        <g ref="ink" stroke="#223d60" fill="none" data-bed-ink=""></g>
      </g>
      <g v-if="showSheet&&marker" :transform="'translate('+marker.x+' '+marker.y+')'" data-line-start><path d="M-3 0H3M0 -3V3" stroke="white" stroke-width="1.7"/><path d="M-3 0H3M0 -3V3" stroke="#a93543" stroke-width=".75"/></g>
      <g v-if="showSheet&&!plotterBusy" :transform="'translate('+penPosition.x+' '+penPosition.y+')'" data-pen-position :aria-label="penNote" tabindex="0">
        <title>{{penNote}}</title>
        <g v-if="guidePen" class="placement-label" aria-hidden="true">
          <path d="M-25-8h8l13 7" fill="none" stroke="#397d78" stroke-width="1.5"/>
          <rect x="-177" y="-19" width="153" height="23" rx="5" fill="#19383e"/>
          <text x="-100.5" y="-3" text-anchor="middle" fill="#f0faf8" font-size="13" font-weight="600">Поставьте ручку сюда</text>
        </g>
        <circle r="5.3" fill="#a3e6d9" fill-opacity=".55" stroke="#216c69" stroke-width="1" :class="{'pen-pulse':guidePen}"/>
        <circle r="1.3" fill="#163d42"/>
        <g :class="{'place-pen':guidePen}"><use href="#bed-pen-shape"/></g>
      </g>
      <g v-if="tab==='ruler'">
        <path v-if="offset" :d="'M'+(-offset.x)+' '+(-offset.y)+'V0H0'" fill="none" stroke="#70579c" stroke-width="1" stroke-dasharray="2 1"/>
        <circle v-if="offset" :cx="-offset.x" :cy="-offset.y" r="2.3" fill="#70579c"/>
        <path d="M-3 0H3M0 -3V3" stroke="#a93543" stroke-width="1"/>
      </g>
      <g v-if="tab==='trial'"><polyline :points="path" fill="none" stroke="#087b70" stroke-width="1.2"/><circle :cx="cursor.x" :cy="cursor.y" r="2.3" fill="#9c382b"/></g>
    </svg><figcaption>
      <template v-if="printing&&tab==='manual'">{{pageHeading}}{{pageDoc.spread?(pageDoc.spread.side==='upper'?' · сверху на столе':' · снизу на столе'):''}}</template>
      <template v-else>{{tab==='ruler'?'Крест — ноль сетки, точка — ориентир кончика':showSheet?'Сетка стола · клетка 10 мм':'210 × 300 мм · клетка 10 мм'}}</template>
      <span v-if="showSheet" class="pen-note">{{penNote}}</span>
      <span v-if="showSheet&&unreachableOuter" class="pen-note">У наружного края {{unreachableOuter.toLocaleString('ru-RU')}} мм вне области письма. Строки уже подогнаны.</span>
    </figcaption></figure>
      <details v-if="showSheet" class="map-legend" :open="!printing"><summary>Обозначения схемы</summary>
      <ul class="map-key" aria-label="Обозначения схемы стола">
        <li><i class="key-blind" aria-hidden="true"/>Слепая зона</li>
        <li v-if="strip"><i class="key-clip" aria-hidden="true"/>Зажим</li>
        <li v-if="redField"><i class="key-red" aria-hidden="true"/>Красное поле · {{redField.width}} мм</li>
        <li><i class="key-area" aria-hidden="true"/>Область письма</li>
        <li><svg viewBox="-19 -29 24 33" aria-hidden="true"><use href="#bed-pen-shape"/></svg>Ручка</li>
      </ul></details>
      <template v-if="printing&&tab==='manual'">
        <label v-if="pages.count>1" class="page-picker">Страница для печати<select :value="index" :disabled="plotterBusy" @change="emit('turn',Number(($event.target as HTMLSelectElement).value))"><option v-for="n in pages.count" :key="n" :value="n-1">{{n}} из {{pages.count}}</option></select></label>
        <button v-if="index>0&&!plotterBusy" class="link-btn" @click="emit('turn',0)">К первой странице</button>
      </template>
    </div>
    <section class="bed-controls">
      <template v-if="tab==='manual'&&desktop">
        <p v-if="doc.notebookLayout==='upright'&&!plotterBusy&&!(plotter?.phase==='print'&&plotter.page===index+1)" class="turn-notice">{{pageHeading}} на сетке, вторая половина {{pageSide==='left'?'справа':'слева'}}. Поставьте под неё опору вровень со столом.</p>
        <p v-else-if="pageDoc.spread&&index>0&&!plotterBusy&&!(plotter?.phase==='print'&&plotter.page===index+1)" class="turn-notice">{{pageDoc.spread.side==='upper'?'Для правой страницы оставьте разворот на месте.':pageDoc.spread.alignToBody?'Выровняйте новый разворот по двум краям.':'Совместите сгиб нового разворота с меткой.'}}</p>
        <DesktopControls :profile="profile" :side="pageSide" :face="contactFace??''" :ready="sheetReady&&!!preparedJob" :problem="jobError||problem||pages.issues[0]||('Нет начертаний: '+pages.absent.join(' '))" :page="index+1" :pages="pages" :make-job="printRequest"
          @next="emit('turn',index+1)" @done="emit('close')" @settings="tab='sheet'" @started="emit('started')"/>
      </template>
      <template v-if="tab==='trial'||tab==='sheet'">
      <div class="dimension-pair"><label class="field">Зажим<select :value="profile.edge" @change="setEdge"><option v-for="(label,k) of edges" :key="k" :value="k">{{label}}</option></select></label>
        <label v-if="profile.edge!=='none'" class="field">Выступ, мм<input type="number" min="1" max="100" step=".1" :value="profile.depth" @change="setDepth"></label></div>
      <p class="bed-free">Свободно по сетке <strong>{{free.w}} × {{free.h}} мм</strong></p>
      <p class="meta">Без зажима кончик ручки не достаёт до первых {{stand.w}} мм слева и {{topReach}} мм сверху.</p>
      </template>
      <RulerCalibration v-if="tab==='ruler'" :offset="offset" :default-measurement="profile.rulerOffset===undefined" @save="setOffset" @clear="setOffset()" @restore="user.bed={...profile,rulerOffset:undefined}"/>
      <template v-else-if="tab==='sheet'">
        <h3>{{doc.format==='notebook'?'Тетрадь':doc.format.toUpperCase()}} · лист {{index+1}} из {{pages.count}}</h3>
        <div v-if="pages.count>1" class="dimension-pair" aria-label="Просмотр страниц задания">
          <button class="quiet" :disabled="index===0" @click="jobNotice='';emit('turn',index-1)">Предыдущая страница</button>
          <button class="quiet" :disabled="index+1>=pages.count" @click="jobNotice='';emit('turn',index+1)">Следующая страница</button>
        </div>
        <p v-if="paperProfile" class="meta">Замеры тетради «{{paperProfile.name}}» заданы профилем. Для собственных замеров выберите «Не выбрано» в разделе «Бумага».</p>
        <button v-if="doc.notebookLayout!=='upright'" class="quiet" :disabled="!!paperProfile" @click="placeNotebook">{{doc.format==='notebook'?'Уложить тетрадь вертикально':'Уложить тетрадь A5 вертикально'}}</button>
        <div v-if="doc.notebookLayout!=='upright'" class="dimension-pair"><button class="quiet" :disabled="!!paperProfile&&doc.orientation!=='portrait'" @click="placeSide('upper')">Правая страница · сверху на столе</button><button class="quiet" :disabled="!!paperProfile&&doc.orientation!=='portrait'" @click="placeSide('lower')">Левая страница · снизу на столе</button></div>
        <template v-if="pageDoc.spread&&placement.rotated&&placement.turn==='left'">
          <div class="dimension-pair"><label class="field">Сгиб Y, мм<input type="number" step=".1" :value="pageDoc.spread.foldY" @change="measureSide('foldY',$event,0,300)"></label>
          <label class="field">Первая полная линия X, мм<input type="number" step=".1" :value="pageDoc.spread.firstRuleX" @change="measureSide('firstRuleX',$event,-150,200)"></label></div>
          <label class="field">От наружного края до красного поля, мм<input type="number" step=".1" :disabled="!!paperProfile" :value="pageDoc.spread.outerMargin" @change="measureSide('outerMargin',$event,0,100)"></label>
          <label class="field">Красная линия Y по шкале стола, мм<input type="number" step=".1" :disabled="!!paperProfile" :value="mm(spreadRedY)" @change="setSpreadRed"></label>
          <p class="meta">Сгиб параллелен X. Строка идёт к меньшему Y, следующая строка смещается вправо. Каждая половина разворота получает своё задание и свой ход ручки.</p>
        </template>
        <label v-if="doc.format==='notebook'&&!placement.rotated" class="field">Красная линия X по сетке стола, мм<input type="number" step=".1" :disabled="!!paperProfile" :value="mm(redLineX)" @change="setRedLine"></label>
        <p v-if="doc.format==='notebook'&&!placement.rotated" class="meta">Для текста оставляется 1,5 мм перед полем. Верхние {{topReach}} мм стола вне хода ручки.</p>
        <p v-if="!placement.rotated" class="meta">Левый край листа — на X{{mm(placement.x)}}. {{pageGrid(pageDoc)?'Первую полную горизонталь совместите с Y'+mm(placement.y+pageGrid(pageDoc)!.top)+'.':'Верхний край — на Y'+mm(placement.y)+'.'}}</p>
        <label class="field">Что выставить по линейке<select :value="placement.anchor??'paper'" @change="changeAnchor"><option value="paper">Угол листа</option><option value="firstLine">Начало первой строки</option></select></label>
        <p class="meta">{{enteringStart?(pageGrid(pageDoc)?'Укажите начало строки по шкале. На схеме сдвинется весь лист.':'Укажите левый край первой строки. Поля текста подстроятся под эту точку.'):'Отсчёт от верхнего левого угла сетки. Пунктир показывает поля текста.'}}</p>
        <div class="dimension-pair"><label class="field">От левого края, мм<input type="number" step=".1" :value="mm(reading.x)" @change="move('x',$event)"></label>
          <label class="field">От верха, мм<input type="number" step=".1" :value="mm(reading.y)" @change="move('y',$event)"></label></div>
        <button v-if="enteringStart&&!pageGrid(pageDoc)" class="link-btn" :disabled="!!paperProfile" @click="useNotebookMark">Лист от нуля, строка на {{notebookStart.x}} × {{notebookStart.y}} мм</button>
        <p v-if="placementError" class="warning" role="alert">{{placementError}}</p>
        <p v-if="cornerStart" class="meta" data-corner-start>Начало строки от угла каретки: X {{mm(cornerStart.x)}} · Y {{mm(cornerStart.y)}} мм</p>
        <button v-else class="link-btn" @click="tab='ruler'">Привязать линейку к каретке</button>
        <label v-if="doc.notebookLayout!=='upright'" class="field">Верх страницы<select :value="placement.rotated?(placement.turn??'right'):'0'" :disabled="!!paperProfile" @change="rotate"><option value="0">Вверх</option><option value="left">Влево</option><option value="right">Вправо</option></select></label>
        <button class="link-btn" :disabled="!!paperProfile" @click="delete doc.bedPlacement;delete doc.spread;placementError=''">Центрировать автоматически</button>
        <p class="bed-result" :class="{warning:bounds&&problem}" role="status">
          {{problem || 'Штрихи помещаются в свободную часть сетки.'}}
        </p>
        <p v-if="!contains(gridRect,paperRect)" class="meta">Часть листа выступает за размеченный стол.</p>
        <button v-if="canFit&&!enteringStart" class="quiet" @click="fit">Подогнать поля под стол</button>
        <button v-if="offset" class="quiet" :disabled="!canExport" @click="exportPlaced">SVG от угла каретки</button>
        <button :class="printing?'quiet':'primary'" :disabled="!sheetReady" @click="downloadJob">Сохранить файл задания</button>
        <p v-if="jobNotice" class="meta" role="status">{{jobNotice}}</p>
      </template>
      <template v-else-if="tab==='trial'">
        <label class="field">Проба<select v-model="trial"><option value="x">Ось X · 2 мм и возврат</option><option value="y">Ось Y · 2 мм и возврат</option><option value="square">Квадрат 20 × 20 мм</option></select></label>
        <p class="bed-result">Показ начинается в 10 клетках вправо и 15 вниз от верхнего левого угла.</p>
        <button class="quiet" @click="playing?stop():play()">{{playing?'Остановить показ':'Показать путь на экране'}}</button>
        <p class="meta">{{profile.axes?.x&&profile.axes?.y?'Путь показан по записанным направлениям обеих осей.':profile.axes?.x||profile.axes?.y?'Направление второй оси условное до проверки.':'По исходным замерам шаг +X идёт вправо, +Y — вниз при зажиме слева.'}} Физическую пробу выполняет локальный агент с пустым держателем.</p>
        <details class="bed-notebook"><summary>Записать направления осей</summary><p>Укажите, куда пошёл пустой держатель при первом шаге по каждой оси. Смотрите на стол как на книжный A4 с зажимом слева.</p>
          <div class="dimension-pair"><label v-for="axis of axes" :key="axis" class="field">Шаг +{{axis.toUpperCase()}}
            <select :value="profile.axes?.[axis]??''" @change="recordDirection(axis,$event)"><option value="">Ещё не проверен</option><option v-for="(label,k) of directions" :key="k" :value="k">{{label}}</option></select></label></div>
        </details>
      </template>
    </section>
  </div>
  <footer v-if="printing&&tab==='manual'" class="bed-footer">
    <details class="paper-tools" :open="editingFirst" @toggle="editingFirst=($event.target as HTMLDetailsElement).open">
      <summary>Бумага и стол</summary>
      <p v-if="doc.notebookLayout==='upright'||doc.format==='a4'">{{!placement.rotated&&placement.x===0&&placement.y===0?'Совместите верхний левый угол страницы А4 с верхним левым углом сетки.':'Совместите страницу А4 с её контуром на схеме.'}}</p>
      <p v-else-if="pageDoc.spread?.alignToBody">Верх страниц смотрит влево. Нижний срез обеих страниц совместите с правой линией сетки, наружный край левой страницы — с нижним краем корпуса.</p>
      <fieldset v-if="doc.format==='notebook'" :disabled="plotterBusy"><FirstNotebookPage :doc="doc" :bed="user.bed" @change="emit('turn',0);editingFirst=false"/></fieldset>
      <div class="tools-links">
        <button v-if="doc.format==='notebook'&&doc.notebookLayout!=='upright'&&!pageDoc.spread?.alignToBody" class="link-btn" :disabled="plotterBusy" @click="placeSide(notebookSide(doc,index)==='left'?'lower':'upper',{alignToBody:true})">Уложить по краям корпуса</button>
        <button v-if="doc.format==='notebook'&&pageDoc.spread" class="link-btn" @click="tab='guide'">Как уложить тетрадь</button>
        <button class="link-btn" :disabled="plotterBusy" @click="tab='sheet'">Настройки стола</button>
      </div>
    </details>
  </footer>
  <footer v-else-if="tab==='sheet'&&doc.format==='notebook'&&pageDoc.spread" class="bed-footer">
    <button class="link-btn" @click="tab='guide'">Как уложить тетрадь</button>
  </footer>
</dialog></template>
<style scoped>
.bed-dialog{width:min(800px,96vw)}.bed-dialog>.welcome-head{align-items:flex-start;margin:0 0 1.25rem}
.bed-dialog>.welcome-head h2{font-size:clamp(1.35rem,2.6vw,1.7rem);line-height:1.15;margin:0}
.bed-dialog>.welcome-head p{margin:.25rem 0 0}.bed-dialog .print-layout{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(1.5rem,3vw,2.5rem)}
.print-layout .bed-controls{padding:.35rem 0 .5rem}
.print-layout .bed-map{height:clamp(180px,36dvh,340px);background:var(--board)}
.print-layout figure figcaption{font-weight:600;color:var(--text);margin:.65rem 0;text-align:left}.page-picker{font-size:.84rem;color:var(--muted);margin:.7rem 0}
.page-picker{display:flex;align-items:center;justify-content:space-between;gap:.5rem}.page-picker select{font:inherit;padding:.2rem .4rem;border-radius:.4rem;background:var(--surface);border:1px solid var(--line);color:var(--text)}
.paper-tools,.map-legend{width:100%;color:var(--muted);font-size:.85rem}.paper-tools>summary,.map-legend>summary{cursor:pointer;padding:.3rem 0;width:fit-content}
.paper-tools>fieldset{padding:0;margin:.75rem 0 0;border:0}.tools-links{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;margin:.65rem 0 0}
.print-layout .turn-notice{margin:0 0 1rem;border-left:2px solid var(--accent);padding:.4rem .7rem}
.bed-footer{display:flex;gap:1.2rem;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:1rem;margin-top:1.25rem}
.back-row{margin-bottom:.75rem}.tool-picker{max-width:25rem;margin-bottom:1rem}
.print-back{position:sticky;top:0;z-index:2;background:var(--surface);padding:.45rem 0;border-bottom:1px solid var(--line)}
@media(max-width:620px){.bed-dialog .print-layout{grid-template-columns:1fr}.print-layout .bed-preview{order:2}.print-layout .bed-map{height:clamp(260px,40dvh,320px)}}
.blind-zone{fill:#667982;fill-opacity:.36}
.pen-note{display:block;margin-top:.25rem;font-size:.8rem;font-weight:400;color:var(--muted);text-wrap:balance}
.map-key{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem .85rem;padding:.75rem .85rem;margin:.55rem 0 .85rem;list-style:none;border:1px solid #3a515b;border-radius:.6rem;background:#182b33;color:#e9f3f3;font-size:.82rem;line-height:1.3}
.map-key li{display:flex;align-items:center;gap:.55rem}
.map-key i,.map-key svg{display:block;flex:none;width:1.15rem}
.map-key i{height:.75rem;border-radius:2px}
.map-key svg{height:1.15rem}
.key-blind{background:#99a9ae}
.key-clip{background:repeating-linear-gradient(135deg,#f2c9ae 0 3px,#a45233 3px 4px)}
.key-area{border:1.5px dashed #79c7c5}
.key-red{background:#793e4b;border-right:2px solid #ff8d9b}
@media(prefers-reduced-motion:no-preference){
  .place-pen{animation:place-bed-pen 2.4s ease-in-out infinite}
  .pen-pulse{animation:bed-target-ring 2.4s ease-out infinite}
}
@keyframes place-bed-pen{0%,100%{transform:translate(-3px,-5px)}45%,72%{transform:translate(0,0)}}
@keyframes bed-target-ring{0%,40%,100%{transform:scale(.9);opacity:.9}75%{transform:scale(1.4);opacity:.4}}
</style>
