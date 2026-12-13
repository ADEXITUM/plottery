<script setup lang="ts">
import {computed,ref} from 'vue'
import type {ObjectBox,DocumentBlock} from '../data/model'
const props=defineProps<{box:ObjectBox;block:DocumentBlock;paper:{w:number;h:number};flowSize:{w:number;h:number}}>()
const emit=defineEmits<{resize:[width:number,height:number];move:[x:number,y:number]}>()
const surface=ref<HTMLElement>(),draft=ref<ObjectBox|null>(null)
const frame=computed(()=>draft.value??props.box)
const floating=computed(()=>!!props.block.mode && props.block.mode!=='flow')
let pointer:number|null=null,action:'move'|'resize'='move',x=0,y=0
function start(e:PointerEvent,kind:typeof action) {
  if(e.button!==0) return
  pointer=e.pointerId;action=kind;x=e.clientX;y=e.clientY;draft.value={...props.box}
  surface.value!.setPointerCapture(e.pointerId);e.preventDefault()
}
function track(e:PointerEvent) {
  if(e.pointerId!==pointer) return
  const r=surface.value!.getBoundingClientRect(),b=props.box
  const dx=(e.clientX-x)*props.paper.w/r.width,dy=(e.clientY-y)*props.paper.h/r.height
  if(action==='move') draft.value={...b,x:Math.min(props.paper.w-2-b.width,Math.max(2,b.x+dx)),y:Math.min(props.paper.h-2-b.height,Math.max(2,b.y+dy))}
  else draft.value={...b,width:Math.min(floating.value?props.paper.w-4:props.flowSize.w,Math.max(8,b.width+dx)),
    height:Math.min(floating.value?props.paper.h-4:props.flowSize.h,Math.max(4,b.height+dy))}
}
function stop(e:PointerEvent,cancel=false) {
  if(e.pointerId!==pointer || !draft.value) return
  if(!cancel) {
    track(e);const b=draft.value
    if(action==='move') emit('move',b.x,b.y)
    else emit('resize',b.width,b.height)
  }
  pointer=null;draft.value=null
}
</script>
<template><div class="object-handles" ref="surface" @pointermove="track" @pointerup="stop($event)" @pointercancel="stop($event,true)">
  <div class="object-outline" :style="{left:100*frame.x/paper.w+'%',top:100*frame.y/paper.h+'%',width:100*frame.width/paper.w+'%',height:100*frame.height/paper.h+'%'}">
    <button v-if="floating" class="float-handle" aria-label="Перетащить объект" title="Перетащить объект" @pointerdown="start($event,'move')">✥</button>
    <button class="size-handle" aria-label="Изменить размер объекта" title="Потяните за угол, чтобы изменить размер" @pointerdown="start($event,'resize')"></button>
    <output v-if="draft">{{Math.round(frame.width)}} × {{Math.round(frame.height)}} мм</output>
  </div>
</div></template>
