<script setup lang="ts">
import {computed,ref,watchEffect,onBeforeUnmount,nextTick} from 'vue'
import type {DiagramBlock,DiagramNode,LetterDocument,Mode,Theme} from '../data/model'
import {positionDiagram} from '../rendering/diagram'
import {moveBy} from '../rendering/diagram-geometry'
import type {DocumentPages} from '../rendering/document-layout'
import PlacementOverlay from './PlacementOverlay.vue'
import SheetWriting from './SheetWriting.vue'
import ObjectHandles from './ObjectHandles.vue'
import {size,makePage,drawTravel,scanned} from '../rendering/pages'
import {paperMargins} from '../rendering/margins'
import type {Rect} from '../plotter/bed'
const props=defineProps<{pages:DocumentPages;index:number;doc:LetterDocument;mode:Mode;theme:Theme;travel:boolean;printable?:Rect;artwork?:boolean;readOnly?:boolean;selection:string;part:string}>()
const emit=defineEmits<{edit:[text:string,inputType:string,afterFigures:boolean];range:[start:number,end:number,head:number];activate:[];scan:[HTMLCanvasElement|null];select:[id:string,part:string];move:[id:string,node:string,x:number,y:number];place:[id:string,after:number|null];turn:[index:number]}>()
const host=ref<HTMLDivElement>(), busy=ref(false), error=ref('')
const writer=ref<InstanceType<typeof SheetWriting>>()
defineExpose({focusWriting:()=>writer.value?.focus(),insertText:(value:string)=>writer.value?.insertText(value),
  setWritingRange:(anchor:number,head:number)=>writer.value?.setRange(anchor,head)})
const active=computed(()=>props.doc.blocks.find(b=>b.id===props.selection))
const box=computed(()=>props.pages.box(props.selection))
const flowSize=computed(()=>{
  const {w,h}=size(props.doc),m=paperMargins(props.doc,w,h)
  return {w:w-m.left-m.right,h:h-m.top-m.bottom}
})
async function resize(width:number,height:number) {
  const block=active.value
  if(block) {Object.assign(block,{width,height});await nextTick();emit('turn',props.pages.pageOf(block.id))}
}
function moveFigure(x:number,y:number) {if(active.value) active.value.position={x,y,page:props.index}}
watchEffect(onCleanup=>{
  const target=host.value
  if(!target) return
  const {pages,index,mode,theme,travel}=props
  const doc={...props.doc}
  let active=true
  emit('scan',null);error.value=''
  const page=props.artwork?makePage(pages,index,doc,'write',theme):makePage(pages,index,doc,mode,theme,true,props.printable)
  if(mode==='write' && props.selection) {
    const selected=[...page.querySelectorAll<SVGGElement>('[data-block-id]')].find(g=>g.dataset.blockId===props.selection)
    selected?.classList.add('active-block')
    const item=[...selected?.querySelectorAll<SVGGElement>('[data-node],[data-edge]')??[]].find(g=>(g.dataset.node??g.dataset.edge)===props.part)
    item?.classList.add('active-part')
  }
  target.replaceChildren(page);busy.value=mode==='scan'
  if(mode==='plot' && travel) drawTravel(page)
  if(mode==='scan') {
    const timer=setTimeout(async()=>{
      try {
        const canvas=await scanned(pages,index,doc,theme)
        if(!active) { canvas.width=0; return }
        canvas.setAttribute('role','img')
        canvas.setAttribute('aria-label','Чёрно-белый скан, лист '+(index+1)+', дефекты '+doc.strength+'%')
        target.replaceChildren(canvas); emit('scan',canvas)
      } catch { if(active) error.value='Не удалось обработать скан. Попробуйте уменьшить размер рисунка или экспортировать штрихи в SVG.' }
      finally { if(active) busy.value=false }
    },80)
    onCleanup(()=>{active=false;clearTimeout(timer)})
  }
},{flush:'post'})
onBeforeUnmount(()=>emit('scan',null))
function click(e:MouseEvent) {
  if(props.mode!=='write'||props.readOnly) return
  const target=e.target as Element
  const block=target.closest<SVGElement>('[data-block-id]')?.dataset.blockId
  if(block) {
    const item=target.closest<SVGElement>('[data-node],[data-edge]')?.dataset
    emit('select',block,item?.node??item?.edge??'');return
  }
}
type Drag={pointer:number;group:SVGGElement;diagram:DiagramBlock;node:DiagramNode;inverse:DOMMatrix;start:DOMPoint;width:number}
let drag:Drag|null=null
function begin(e:PointerEvent) {
  if(props.mode!=='write'||props.readOnly||drag||e.button!==0) return
  if(!(e.target as Element).closest('[data-block-id]')) {
    if(writer.value?.begin(e)) {host.value!.setPointerCapture(e.pointerId);e.preventDefault()}
    return
  }
  const el=(e.target as Element).closest<SVGGElement>('[data-node]')
  const group=el?.closest<SVGGElement>('[data-diagram]'),matrix=group?.getScreenCTM()
  if(!group||!matrix) return
  const id=group.closest<SVGGElement>('[data-block-id]')?.dataset.blockId
  const diagram=props.doc.blocks.find(b=>b.id===id)
  if(diagram?.kind!=='diagram') return
  const node=diagram.nodes.find(n=>n.id===el!.dataset.node)
  if(!node) return
  const inverse=matrix.inverse(),start=new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse)
  drag={pointer:e.pointerId,group,diagram,node,inverse,start,width:Number(group.dataset.width)}
  host.value!.setPointerCapture(e.pointerId);e.preventDefault()
}
function destination(d:Drag,e:PointerEvent) {
  const point=new DOMPoint(e.clientX,e.clientY).matrixTransform(d.inverse)
  return moveBy(d.node,point.x-d.start.x,point.y-d.start.y,d.width,Number(d.group.dataset.fieldHeight))
}
function touchStart(e:TouchEvent) {
  // SVG groups do not consistently suppress native panning on touch devices.
  // Keep the rest of the page scrollable while a pen block is being dragged.
  if(props.mode==='write'&&!props.readOnly && (e.target as Element).closest('[data-node]') && e.cancelable) e.preventDefault()
}
function moving(e:PointerEvent) {
  writer.value?.moving(e)
  if(!drag||e.pointerId!==drag.pointer) return
  positionDiagram(drag.group,drag.diagram,drag.width,{id:drag.node.id,...destination(drag,e)})
}
function finish(e:PointerEvent,cancelled=false) {
  writer.value?.finish(e)
  const d=drag
  if(!d||e.pointerId!==d.pointer) return
  drag=null
  if(host.value?.hasPointerCapture(e.pointerId)) host.value.releasePointerCapture(e.pointerId)
  if(!d.group.isConnected) return
  if(cancelled||props.readOnly) {positionDiagram(d.group,d.diagram,d.width);return}
  const {x,y}=destination(d,e)
  emit('select',d.diagram.id,d.node.id)
  if(x!==d.node.x||y!==d.node.y) emit('move',d.diagram.id,d.node.id,x,y)
}
</script>
<template><div class="board"><div class="sheet-frame" :style="{'--sw':size(doc).w,'--page-ratio':size(doc).w/size(doc).h,'aspect-ratio':size(doc).w+'/'+size(doc).h}"><div ref="host" class="sheet" :aria-busy="busy" @click="click" @dblclick="!($event.target as Element).closest('[data-block-id]') && writer?.word($event)" @pointerdown="begin" @touchstart="touchStart" @pointermove="moving" @pointerup="finish($event)" @pointercancel="finish($event,true)" @lostpointercapture="finish($event,true)"></div>
  <SheetWriting v-if="mode==='write'&&!readOnly" ref="writer" :doc="doc" :pages="pages" :index="index" @edit="(value,inputType,afterFigures)=>emit('edit',value,inputType,afterFigures)" @activate="emit('activate')" @range="(a,b,h)=>emit('range',a,b,h)" @turn="emit('turn',$event)"/>
  <ObjectHandles v-if="mode==='write'&&!readOnly&&active&&box?.page===index" :block="active" :box="box" :paper="size(doc)" :flow-size="flowSize" @resize="resize" @move="moveFigure"/>
  <PlacementOverlay v-if="mode==='write'&&!readOnly&&selection&&(!active?.mode||active.mode==='flow')" :id="selection" :pages="pages" :index="index" :doc="doc" @place="(id,after)=>emit('place',id,after)" @turn="emit('turn',$event)"/>
  <slot/>
</div><span v-if="busy" class="render-status">Проявляем скан…</span></div><p v-if="error" class="output-error" role="alert">{{error}}</p></template>
