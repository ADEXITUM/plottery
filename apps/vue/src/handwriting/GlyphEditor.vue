<script setup lang="ts">
import {computed,onBeforeUnmount,ref,watch} from 'vue'
import type {Notebook} from '../data/model'
import {inContext} from './fit'
import {engine,type RenderHand} from './engine'

type Lines=Notebook['letters'][string]
type Point=Lines[number][number]
const props=defineProps<{letter:string;hand:RenderHand;text:string;lines?:Lines}>()
const emit=defineEmits<{apply:[lines:Lines];editing:[active:boolean]}>()
const strokePath=window.PocherkStrokes.path
const board=ref<SVGSVGElement>()
const drawButton=ref<HTMLButtonElement>(),nodeButton=ref<HTMLButtonElement>()
const mode=ref<'draw'|'nodes'>()
const nodes=ref<Lines>([])
const changes=ref<Lines[]>([])
const copy=()=>nodes.value.map(line=>line.map(([x,y]):Point=>[x,y]))
const limit=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,Math.round(n*10)/10))
const own=computed(()=>props.hand.personalForms?.[props.letter])
const index=computed(()=>props.hand.forms[props.letter]?.[0]??engine.baseForm(props.hand.family,props.letter))
function cancel(){
  mode.value=undefined;nodes.value=[];changes.value=[]
}
watch([index,own],cancel)
onBeforeUnmount(()=>{if(mode.value)emit('editing',false)})
watch(mode,(value,previous)=>{
  emit('editing',!!value)
  const control=value?board.value:previous==='draw'?drawButton.value:nodeButton.value
  control?.focus({preventScroll:true})
  control?.scrollIntoView({block:value?'center':'nearest'})
},{flush:'post'})
function start(){
  mode.value='nodes'
  if(own.value&&props.lines){
    nodes.value=props.lines.map(line=>line.map(([x,y])=>[x,y]))
    return
  }
  const forms=engine.library[props.letter]
  const path=document.createElementNS('http://www.w3.org/2000/svg','path')
  // Convert each pen-down path separately. Moving to a new stroke must never draw a bridge.
  nodes.value=(forms[index.value]??forms[0]).strokes.flatMap(window.PocherkVariation.subpaths).map(d=>{
    path.setAttribute('d',d)
    const length=path.getTotalLength(),count=Math.max(1,Math.min(120,Math.ceil(length/3)))
    return Array.from({length:count+1},(_,i):Point=>{
      const p=path.getPointAtLength(length*i/count)
      return [limit(p.x+10,0,78),limit(p.y,-44,16)]
    })
  })
}
const word=computed(()=>inContext(props.text,props.letter))
const preview=computed(()=>{
  const glyphs=window.PocherkStrokes.compile({[props.letter]:nodes.value})
  return engine.render(word.value,{...props.hand,personalForms:{...props.hand.personalForms,...glyphs}}).page.outerHTML
})
let drag:{id:number;point:Point;line?:Point[]}|undefined
function position(e:PointerEvent):Point{
  const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(board.value!.getScreenCTM()!.inverse())
  return [limit(p.x,0,78),limit(p.y,-44,16)]
}
function draw(e:PointerEvent){
  if(mode.value!=='draw'||drag||nodes.value.length>=64||e.button!==0)return
  board.value!.setPointerCapture(e.pointerId)
  remember()
  const point=position(e)
  nodes.value.push([point])
  drag={id:e.pointerId,point,line:nodes.value.at(-1)}
}
function finish(e:PointerEvent){
  if(e.pointerId===drag?.id)drag=undefined
}
function remember(){
  if(changes.value.length===32)changes.value.shift()
  changes.value.push(copy())
}
function press(e:PointerEvent,point:Point){
  if(drag)return
  board.value!.setPointerCapture(e.pointerId)
  remember()
  drag={id:e.pointerId,point}
}
function move(e:PointerEvent){
  if(e.pointerId!==drag?.id)return
  const point=position(e)
  if(drag.line){
    const [x,y]=drag.line.at(-1)!
    if(drag.line.length<768&&Math.hypot(point[0]-x,point[1]-y)>.45)drag.line.push(point)
  }else [drag.point[0],drag.point[1]]=point
}
function nudge(e:KeyboardEvent,point:Point){
  const step:Record<string,Point>={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}
  const delta=step[e.key]
  if(!delta)return
  e.preventDefault()
  remember()
  point[0]=limit(point[0]+delta[0]*.5,0,78);point[1]=limit(point[1]+delta[1]*.5,-44,16)
}
function undo(){
  if(changes.value.length)nodes.value=changes.value.pop()!
}
</script>

<template>
  <div v-if="!mode" class="actions">
    <button ref="drawButton" class="quiet" @click="mode='draw'">Нарисовать «{{letter}}»</button>
    <button ref="nodeButton" v-if="own||engine.library[letter]" class="quiet" @click="start">Изменить по узлам</button>
  </div>
  <div v-else class="nodes" @keydown.ctrl.z.prevent.stop="undo">
    <svg ref="board" viewBox="-3 -47 84 66" tabindex="0" :aria-label="mode==='draw'?'Поле для рисования':'Узлы буквы'" @pointerdown="draw" @pointermove="move" @lostpointercapture="finish">
      <path d="M0 0H78 M0 -18H78" stroke="#b1cbc7" stroke-width=".25"/>
      <template v-for="(line,i) in nodes" :key="i">
        <path :d="strokePath(line)" fill="none" stroke="#253e7b" stroke-width="1.5" stroke-linecap="round"/>
        <circle v-for="(p,j) in mode==='nodes'?line:[]" :key="j" :cx="p[0]" :cy="p[1]" r="1.1" tabindex="0"
          :aria-label="'Штрих '+(i+1)+', узел '+(j+1)" @pointerdown.prevent="press($event,p)" @keydown="nudge($event,p)"/>
      </template>
    </svg>
    <div>
      <p class="meta">{{mode==='draw'?'Напишите «'+letter+'» мышью или пером на нижней линии.':'Перетащите точку или сдвиньте её стрелками.'}} Личная буква пишется отдельно.</p>
      <div class="word" v-html="preview"></div>
      <div class="actions">
        <button class="quiet" :disabled="!changes.length" @click="undo">{{mode==='draw'?'Отменить штрих':'Отменить узел'}}</button>
        <button v-if="mode==='draw'&&nodes.length" class="quiet" @click="remember();nodes=[]">Очистить</button>
        <button class="quiet" @click="cancel">Отмена</button>
        <button class="primary" :disabled="!nodes.length" @click="emit('apply',copy());cancel()">Принять букву</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.nodes,.actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:10px}
.nodes>svg,.nodes>div{flex:1 1 270px;min-width:0}
.nodes>svg,.word{background:#fbfcfa;border-radius:10px}
.nodes>svg{touch-action:none;max-height:310px;cursor:crosshair;border:1px solid var(--line)}
circle{cursor:grab;fill:white;stroke:#11736d;stroke-width:.45}
circle:focus,circle:hover{fill:#f6ac39;outline:none}
.word{margin-top:10px}
.word :deep(svg){display:block;width:100%;height:96px}
.actions button,.link-btn{font-size:.84rem}
</style>
