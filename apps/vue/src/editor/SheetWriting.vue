<script setup lang="ts">
import {computed,nextTick,onMounted,onBeforeUnmount,ref,watch} from 'vue'
import type {LetterDocument} from '../data/model'
import type {DocumentPages,WritingLine} from '../rendering/document-layout'
import {size} from '../rendering/pages'
import {paperMargins} from '../rendering/margins'

const props=defineProps<{doc:LetterDocument;pages:DocumentPages;index:number}>()
const emit=defineEmits<{edit:[value:string,inputType:string,afterFigures:boolean];range:[start:number,end:number,head:number];turn:[page:number];activate:[]}>()
const surface=ref<HTMLElement>(),input=ref<HTMLTextAreaElement>(),focused=ref(false)
const start=ref(0),end=ref(0),head=ref(0),preferred=ref(-1)
const paper=computed(()=>size(props.doc))
let pointer:number|null=null,anchor=0,preferredX:number|undefined
let downX=0,downY=0,edge=0,lastX=0,timer:ReturnType<typeof setTimeout>|undefined
const composing=ref(false)
function nearest(values:number[],value:number) {
  let low=0,high=values.length-1
  while(low<high) {const mid=(low+high)>>1;if(values[mid]<value) low=mid+1;else high=mid}
  return low && value-values[low-1]<values[low]-value?low-1:low
}
function findLine(offset:number) {
  const lines=props.pages.writing,picked=lines[preferred.value]
  if(picked && picked.offsets[0]<=offset && picked.offsets.at(-1)!>=offset) return picked
  let low=0,high=lines.length-1
  while(low<high){const mid=Math.ceil((low+high)/2);if(lines[mid].offsets[0]<=offset) low=mid;else high=mid-1}
  return lines[low]
}
// A click below a trailing inline figure offers a new paragraph. Keep the
// document unchanged until the first character, including during selection.
const afterFigures=ref(false)
const caption=computed(()=>{
  const last=props.pages.writing.at(-1)!
  if(props.index!==props.pages.count-1)return
  const bottoms=props.doc.blocks.flatMap(block=>{
    if(block.mode&&block.mode!=='flow')return []
    const box=props.pages.box(block.id)
    return box?.page===props.index?[box.y+box.height]:[]
  })
  const bottom=Math.max(...bottoms)
  if(!bottoms.length||(last.page===props.index&&bottom<=last.y+last.fall))return
  const {rise,fall}=last
  return {x:paperMargins(props.doc,paper.value.w,paper.value.h).left,y:Math.min(paper.value.h-fall,bottom+rise+1),rise,fall,page:props.index,bottom}
})
const caret=computed(()=>{
  if(afterFigures.value&&caption.value)return caption.value
  const line=findLine(head.value)
  return {x:line.xs[nearest(line.offsets,head.value)],y:line.y,rise:line.rise,fall:line.fall,page:line.page}
})
const highlights=computed(()=>props.pages.pageLines(props.index).flatMap(l=>{
  if(start.value===end.value||end.value<=l.offsets[0]||start.value>l.offsets.at(-1)!) return []
  const x=l.xs[nearest(l.offsets,start.value)],right=l.xs[nearest(l.offsets,end.value)]
  return [{x,y:l.y-l.rise,height:l.rise+l.fall,width:Math.max(.8,right-x)}]
}))
function sync(follow=false) {
  const el=input.value
  if(!el) return
  start.value=el.selectionStart;end.value=el.selectionEnd
  head.value=el.selectionDirection==='backward'?start.value:end.value
  emit('range',start.value,end.value,head.value)
  if(follow && focused.value && caret.value.page!==props.index) emit('turn',caret.value.page)
}
function setRange(a:number,b:number,line?:WritingLine) {
  afterFigures.value=false
  preferred.value=line?.index??-1
  input.value!.setSelectionRange(Math.min(a,b),Math.max(a,b),b<a?'backward':'forward')
  sync(true)
}
function hit(e:PointerEvent|MouseEvent) {
  const r=surface.value!.getBoundingClientRect(),{w,h}=paper.value
  const x=(e.clientX-r.left)*w/r.width,y=(e.clientY-r.top)*h/r.height
  if(caption.value&&y>=caption.value.bottom){
    return {line:props.pages.writing.at(-1)!,offset:props.doc.text.length,caption:true}
  }
  const candidates=props.pages.pageLines(props.index)
  const distance=(line:WritingLine)=>Math.abs((line.page-props.index)*h+line.y-line.rise/2-y)
  const line=(candidates.length?candidates:props.pages.writing).reduce((a,b)=>distance(a)<=distance(b)?a:b)
  const below=line===candidates.at(-1)&&y>line.y+line.fall
  return {line,offset:below?line.offsets.at(-1)!:line.offsets[nearest(line.xs,x)],caption:false}
}
function begin(e:PointerEvent) {
  if(e.button!==0 || pointer!==null) return false
  const {line,offset,caption}=hit(e)
  anchor=e.shiftKey?(head.value===start.value?end.value:start.value):offset
  downX=e.clientX;downY=e.clientY;preferredX=undefined;pointer=e.pointerId
  if(focused.value) emit('activate')
  focus()
  if(caption&&!e.shiftKey){
    afterFigures.value=true
    preferred.value=-1
    input.value!.setSelectionRange(offset,offset)
    sync()
  }else setRange(anchor,offset,line)
  return true
}
function stopTurning() {clearTimeout(timer);edge=0}
function extendToPage() {
  if(!edge||pointer===null) return
  let boundary:WritingLine|undefined
  for(let i=props.index+edge;i>=0&&i<props.pages.count&&!boundary;i+=edge) {
    const lines=props.pages.pageLines(i)
    boundary=edge>0?lines[0]:lines.at(-1)
  }
  if(!boundary) {stopTurning();return}
  setRange(anchor,boundary.offsets[nearest(boundary.xs,lastX)],boundary)
  timer=setTimeout(extendToPage,700)
}
function moving(e:PointerEvent) {
  if(pointer!==e.pointerId) return
  if(Math.hypot(e.clientX-downX,e.clientY-downY)<5) return
  const {line,offset}=hit(e);setRange(anchor,offset,line)
  const r=surface.value!.getBoundingClientRect()
  lastX=(e.clientX-r.left)*paper.value.w/r.width
  const dir=e.clientY>r.bottom-12?1:e.clientY<r.top+12?-1:0
  if(dir!==edge){stopTurning();edge=dir;if(dir) timer=setTimeout(extendToPage,550)}
}
function finish(e:PointerEvent) {if(pointer===e.pointerId){pointer=null;stopTurning()}}
function word(e:MouseEvent) {
  const {offset,line}=hit(e)
  const segment=new Intl.Segmenter('ru',{granularity:'word'}).segment(props.doc.text).containing(offset)
  if(segment) setRange(segment.index,segment.index+segment.segment.length,line)
}
function changed(event?:Event) {
  preferred.value=-1;preferredX=undefined
  const el=input.value!,previous=props.doc.text
  const append=afterFigures.value&&!!caption.value&&el.value.startsWith(previous)&&el.value.length>previous.length
  afterFigures.value=false
  if(append&&previous&&!previous.endsWith('\n')){
    el.setRangeText('\n',previous.length,previous.length,'preserve')
  }
  emit('edit',el.value,event instanceof InputEvent?event.inputType:'',append)
  sync()
  nextTick(async()=>{
    sync(true)
    await nextTick()
    if(focused.value)input.value?.scrollIntoView({block:'nearest',inline:'nearest'})
  })
}
function key(e:KeyboardEvent) {
  if(composing.value||e.isComposing||e.metaKey||e.ctrlKey||e.altKey) return
  if(afterFigures.value&&e.key==='Backspace'){
    e.preventDefault()
    afterFigures.value=false
    return
  }
  if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown','Home','End'].includes(e.key))afterFigures.value=false
  const line=findLine(head.value)
  let next=line,pos=head.value
  if(e.key==='ArrowUp'||e.key==='ArrowDown') {
    preferredX??=caret.value.x
    const i=Math.max(0,Math.min(props.pages.writing.length-1,line.index+(e.key==='ArrowUp'?-1:1)))
    next=props.pages.writing[i];pos=next.offsets[nearest(next.xs,preferredX)]
  } else if(e.key==='Home'||e.key==='End') {
    preferredX=undefined;pos=e.key==='Home'?line.offsets[0]:line.offsets.at(-1)!
  } else {preferredX=undefined;preferred.value=-1;return}
  e.preventDefault()
  setRange(e.shiftKey?(head.value===start.value?end.value:start.value):pos,pos,next)
}
function focus() {input.value?.focus({preventScroll:true})}
function insertText(value:string) {
  if(!input.value) return
  focus()
  // Native insertion keeps toolbar paste in the same undo history as typing.
  if(document.execCommand('insertText',false,value)) return
  const el=input.value
  el.setRangeText(value.replace(/\r\n?/g,'\n'),el.selectionStart,el.selectionEnd,'end');changed()
}
function selectionChanged() {
  const el=input.value
  if(el&&(el.selectionStart!==el.value.length||el.selectionEnd!==el.value.length))afterFigures.value=false
  if(el && document.activeElement===el && (start.value!==el.selectionStart || end.value!==el.selectionEnd ||
    head.value!==(el.selectionDirection==='backward'?el.selectionStart:el.selectionEnd))) sync(true)
}
onMounted(()=>{
  const el=input.value!,first=props.pages.pageLines(props.index)[0]?.offsets[0]??0
  el.value=props.doc.text;el.setSelectionRange(first,first);sync()
  document.addEventListener('selectionchange',selectionChanged)
})
onBeforeUnmount(()=>{stopTurning();document.removeEventListener('selectionchange',selectionChanged)})
watch([()=>props.index,()=>props.doc.id],()=>{afterFigures.value=false})
watch(()=>props.doc.text,value=>{if(input.value && !composing.value && input.value.value!==value) {input.value.value=value;sync()}})
defineExpose({begin,moving,finish,word,focus,insertText,setRange})
</script>
<template><div class="writing-surface" ref="surface">
  <span v-if="!focused&&!doc.text&&!doc.blocks.length" class="empty-sheet" :style="{left:100*caret.x/paper.w+'%',top:100*(caret.y-caret.rise)/paper.h+'%'}">Начните писать…</span>
  <svg v-if="focused" class="writing-marks" :viewBox="'0 0 '+paper.w+' '+paper.h" aria-hidden="true">
    <rect v-for="(r,i) of highlights" :key="i" :x="r.x" :y="r.y" :width="r.width" :height="r.height" fill="#4a93d54a"/>
    <path v-if="start===end&&caret.page===index" class="writing-caret" :d="'M'+caret.x+' '+(caret.y-caret.rise)+'v'+(caret.rise+caret.fall)"/>
  </svg>
  <textarea id="phrase" ref="input" class="sheet-input" aria-label="Текст документа на листе" wrap="off" spellcheck="false"
    :style="{left:Math.min(98,caret.x/paper.w*100)+'%',top:Math.min(98,Math.max(0,(caret.y-caret.rise)/paper.h*100))+'%'}"
    @focus="focused=true;emit('activate')" @blur="focused=false" @input="changed" @select="sync()" @keydown="key" @keyup="sync(true)"
    @compositionstart="composing=true" @compositionend="composing=false;changed()"></textarea>
</div></template>
