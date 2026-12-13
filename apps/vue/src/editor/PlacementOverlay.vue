<script setup lang="ts">
import {computed,ref,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import type {DocumentPages} from '../rendering/document-layout'
import type {LetterDocument} from '../data/model'
import {rowY,size} from '../rendering/pages'
const props=defineProps<{id:string;pages:DocumentPages;index:number;doc:LetterDocument}>()
const emit=defineEmits<{place:[id:string,after:number|null];turn:[index:number]}>()
const layer=ref<HTMLElement>(),armed=ref(false),hover=ref(-1)
const origin=computed(()=>props.pages.blockRow(props.index,props.id))
const sites=computed(()=>props.pages.sites(props.index))
const label=(after:number|null)=>after===null?'В конец текста':after===0?'В начало текста':'После абзаца '+after
const top=(row:number)=>100*rowY(row,props.doc)/size(props.doc).h+'%'
let pointer:number|null=null,startY=0,startX=0,moved=false,timer:ReturnType<typeof setTimeout>|undefined,edge=0
function stopTurn(){clearTimeout(timer);edge=0}
function turnAtEdge() {
  const page=props.index+edge
  if(!edge || pointer===null || page<0 || page>=props.pages.count) {stopTurn();return}
  emit('turn',page);hover.value=-1
  timer=setTimeout(turnAtEdge,700)
}
function stop() {stopTurn();armed.value=false;hover.value=-1;pointer=null}
function place(i:number) {
  const site=sites.value[i]
  if(site) emit('place',props.id,site.after)
  stop()
}
function begin(e:PointerEvent) {
  if(e.button!==0 || pointer!==null) return
  armed.value=true;pointer=e.pointerId;startY=e.clientY;startX=e.clientX;moved=false
  layer.value!.setPointerCapture(e.pointerId);e.preventDefault()
}
function track(e:PointerEvent) {
  if(pointer!==e.pointerId) return
  moved ||= Math.hypot(e.clientX-startX,e.clientY-startY)>4
  if(!moved) return
  const rect=layer.value!.getBoundingClientRect(),local=e.clientY-rect.top
  const inside=e.clientX>=rect.left-6 && e.clientX<=rect.right+6 && local>=-6 && local<=rect.height+6
  let slot=-1,distance=Infinity
  if(inside) for(const [i,s] of sites.value.entries()) {
    const delta=Math.abs(local-rect.height*rowY(s.row,props.doc)/size(props.doc).h)
    if(delta<distance) {slot=i;distance=delta}
  }
  hover.value=slot
  const dir=!inside?0:local<18 && props.index>0?-1:local>rect.height-18 && props.index+1<props.pages.count?1:0
  if(dir!==edge) {
    stopTurn();edge=dir
    if(dir) timer=setTimeout(turnAtEdge,550)
  }
}
function finish(e:PointerEvent) {
  if(pointer!==e.pointerId) return
  track(e);pointer=null;stopTurn()
  if(moved) {if(hover.value>=0) place(hover.value);else stop()}
}
function keyboardStart() {
  armed.value=true
  nextTick(()=>layer.value?.querySelector<HTMLButtonElement>('.drop-site')?.focus())
}
function escape(e:KeyboardEvent) {if(armed.value&&e.key==='Escape') stop()}
watch(()=>props.id,stop)
onMounted(()=>window.addEventListener('keydown',escape))
onBeforeUnmount(()=>{stopTurn();window.removeEventListener('keydown',escape)})
</script>
<template><div ref="layer" class="placement-overlay" @pointermove="track" @pointerup="finish" @pointercancel="stop">
  <button v-if="origin!==undefined && !armed" class="move-insert" :style="{top:top(origin)}" aria-label="Переместить вставку между абзацами" title="Перетащите вставку к нужному абзацу" @pointerdown="begin" @click="($event.detail===0)&&keyboardStart()"><svg viewBox="0 0 14 18" aria-hidden="true"><circle v-for="n of 6" :key="n" :cx="n%2?4:10" :cy="3+Math.floor((n-1)/2)*6" r="1.3"/></svg></button>
  <template v-if="armed">
    <div class="move-hint">Выберите место для вставки <button @click="stop">Отмена</button></div>
    <button v-for="(s,i) of sites" :key="String(s.after)" class="drop-site" :class="{near:hover===i}" :style="{top:top(s.row)}" @click="place(i)"><span>{{label(s.after)}}</span></button>
  </template>
</div></template>
