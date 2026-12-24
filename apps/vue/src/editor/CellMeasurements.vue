<script setup lang="ts">
import {computed} from 'vue'
import type {CellGrid,LetterDocument} from '../data/model'
import {notebookGrid,lastCell,frameInsets,redMargin} from '../data/notebook-paper'
import {notebookSize} from '../rendering/pages'
import {mm} from './paper-labels'
const props=defineProps<{doc:LetterDocument;width:number;side:'left'|'right';readonly?:boolean}>()
const emit=defineEmits<{change:[grid:CellGrid];align:[grid:CellGrid]}>()
const grid=computed(()=>notebookGrid(props.doc)),size=computed(()=>notebookSize(props.doc))
const frame=computed(()=>frameInsets(props.doc,props.side))
const outerKey=computed(()=>props.side==='right'?'right':'left')
const outerCell=computed(()=>grid.value[outerKey.value]??grid.value.left)
const labels=computed(()=>({width:'Ширина клетки',height:'Высота клетки',[outerKey.value]:'Обрезная клетка '+(props.side==='right'?'справа':'слева'),top:'Обрезная клетка сверху'}))
const alignedRight=computed(()=>{
  if(props.side!=='right'||props.doc.ruling!=='grid'||props.doc.orientation!=='portrait')return
  const distance=redMargin(props.doc,'right')-frame.value.right
  if(distance<=0)return
  return lastCell(distance,0,grid.value.width)
})
function fieldValue(key:keyof CellGrid){return grid.value[key]??outerCell.value}
function maximum(key:keyof CellGrid){return key==='left'||key==='right'?grid.value.width:key==='top'?grid.value.height:20}
function change(key:keyof CellGrid,event:Event) {
  const input=event.target as HTMLInputElement
  if(input.validity.valid&&Number.isFinite(input.valueAsNumber)) {
    const g={...grid.value,[key]:input.valueAsNumber}
    if(g.left>=g.width) g.left%=g.width
    if(g.right!==undefined&&g.right>=g.width)g.right%=g.width
    if(g.top>=g.height) g.top%=g.height
    emit('change',g)
  }
  input.value=String(fieldValue(key))
}
const diagram=computed(()=>{
  const g=grid.value,rows=3.4*g.height
  return {w:6*g.width,h:rows+g.top}
})
</script>
<template><div class="cell-measurements">
  <p v-if="readonly" class="meta">Обрезная клетка сверху {{mm(grid.top)}} мм · {{side==='right'?'справа':'слева'}} {{mm(outerCell)}} мм.</p>
  <div v-else class="dimension-pair"><label v-for="(label,key) of labels" :key="key" class="field">{{label}}, мм
    <input type="number" :min="key==='width'||key==='height'?2:0" :max="maximum(key as keyof CellGrid)" step=".01" :value="fieldValue(key as keyof CellGrid)" @change="change(key as keyof CellGrid,$event)">
  </label></div>
  <template v-if="alignedRight!==undefined&&Math.abs(alignedRight-outerCell)>.01">
    <p class="meta">Если красная линия идёт по границе клетки, совместите с ней сетку правой страницы.</p>
    <button type="button" class="link-btn" @click="emit('align',{...grid,right:alignedRight})">Совместить клетки с красной линией{{readonly?' в профиле':''}}</button>
  </template>
  <p v-if="doc.notebookLayout==='upright'" class="meta">Обрезную клетку измеряйте от внутреннего края рамки.</p>
  <p class="meta">У сгиба {{mm(lastCell(width-frame.left-frame.right,outerCell,grid.width))}} мм · снизу {{mm(lastCell(size.h-frame.top-frame.bottom,grid.top,grid.height))}} мм.</p>
  <details class="cell-help"><summary>Что такое обрезная клетка?</summary>
    <figure><svg :viewBox="'0 0 '+diagram.w+' '+diagram.h" role="img" aria-label="Край страницы с обрезной клеткой и первой строкой">
      <rect width="100%" height="100%" fill="white"/>
      <g :transform="side==='right'?'translate('+diagram.w+' 0) scale(-1 1)':undefined"><g fill="#f6dbba"><rect :width="diagram.w" :height="grid.top"/><rect :width="outerCell" :height="diagram.h"/></g>
      <g stroke="#a2c6d6" stroke-width=".13"><line v-for="i in 7" :key="'v'+i" :x1="outerCell+(i-1)*grid.width" :x2="outerCell+(i-1)*grid.width" y1="0" :y2="diagram.h"/>
        <line v-for="i in 4" :key="i" :y1="grid.top+(i-1)*grid.height" :y2="grid.top+(i-1)*grid.height" x1="0" :x2="diagram.w"/></g></g>
      <g :transform="'translate('+((side==='left'?outerCell:0)+grid.width*.45)+' '+grid.top+') scale('+grid.width+' '+grid.height+')'" fill="none" stroke="#294e78" stroke-width=".075" stroke-linecap="round" stroke-linejoin="round">
        <path d="M0 2 Q.55 .8 .96 .04 Q1 .02 1 .18 L1.17 1.92 Q1.2 2.12 1.48 1.77 M.28 1.42 L1.1 1.34 M2.12 1.16 C1.55 .73 1.25 1.99 1.66 1.97 Q1.92 1.96 2.14 1.1 Q1.9 2.39 2.46 1.73"/></g>
    </svg><figcaption>Обрезная клетка — часть клетки между срезом бумаги и первой линией сетки. Если линия проходит по самому краю, укажите 0 мм.</figcaption></figure>
    <p class="meta">При размере почерка 100 % заглавная занимает две полные клетки, основная часть строчной — нижнюю.</p>
  </details>
</div></template>
