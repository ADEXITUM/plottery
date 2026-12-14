<script setup lang="ts">
import {computed,ref,shallowRef,watch,onMounted,onBeforeUnmount} from 'vue'
import {initialThreshold,type TracePreview} from './trace'
import {readDrawing} from './decode'
import {cropBetween,type CropRect,type ImageMode,type ImageRegion} from './photo'
import {listenForImagePaste,readClipboardImage} from './clipboard'
import {penPath} from '../../rendering/sketch'
import type {PenPoint,TracedDrawing} from '../../data/model'

const emit=defineEmits<{apply:[drawing:TracedDrawing];close:[]}>()
const props=defineProps<{initialFile?:File}>()
const dialog=ref<HTMLDialogElement>(),original=ref<SVGSVGElement>()
const source=shallowRef<Awaited<ReturnType<typeof readDrawing>>>(),drawing=shallowRef<TracedDrawing>()
const filename=ref(''),threshold=ref(160),details=ref(42),clean=ref(true),shade=ref(false),invert=ref(false),fast=ref(false)
const detail=ref(false),smooth=ref(false),gap=ref(0),joined=ref(0)
const marking=ref(false),labels=shallowRef<CropRect[]>([])
const busy=ref(false),error=ref(''),dragging=ref(false),hatchCount=ref(0),omitted=ref(0)
const mode=ref<ImageMode>('ink'),tool=ref<ImageRegion['kind']>('all')
const crop=shallowRef<CropRect>(),draftCrop=shallowRef<CropRect>()
const points=ref<PenPoint[]>([]),closed=ref(false)
const modes={ink:'Рисунок',edges:'Детали фото',silhouette:'Силуэт'}
const tools={all:'Всё фото',crop:'Обрезать',outline:'Обвести объект'}
const imageBox=computed(()=>source.value?`0 0 ${source.value.image.width} ${source.value.image.height}`:'')
const region=computed<ImageRegion>(()=>{
  if(tool.value==='crop'&&crop.value)return {kind:'crop',rect:crop.value}
  if(tool.value==='outline'&&closed.value)return {kind:'outline',points:points.value.map(([x,y])=>[x,y])}
  return {kind:'all'}
})
const overlayCrop=computed(()=>draftCrop.value??(tool.value==='crop'?crop.value:undefined))
const mask=computed(()=>{
  if(!source.value)return ''
  const {width,height}=source.value.image,outer=`M0 0H${width}V${height}H0Z`
  if(overlayCrop.value){
    const {x,y,width:w,height:h}=overlayCrop.value
    return outer+`M${x} ${y}h${w}v${h}h${-w}Z`
  }
  return tool.value==='outline'&&closed.value?outer+penPath(points.value)+'Z':''
})
let version=0
let anchor:{id:number;point:PenPoint}|undefined
let stopPaste:(()=>void)|undefined
onMounted(()=>{
  const modal=dialog.value!
  modal.showModal()
  stopPaste=listenForImagePaste(modal,()=>modal.open,file=>void openFile(file),message=>{error.value=message})
  if(props.initialFile)void openFile(props.initialFile)
})
onBeforeUnmount(()=>{version++;stopPaste?.()})

async function openFile(file?:File) {
  if(!file)return
  const current=++version
  source.value=undefined;drawing.value=undefined;error.value='';busy.value=true;filename.value=file.name
  labels.value=[];marking.value=false;gap.value=0;joined.value=0
  mode.value='ink';tool.value='all';crop.value=undefined;draftCrop.value=undefined
  points.value=[];closed.value=false;invert.value=false;anchor=undefined
  try {
    const decoded=await readDrawing(file)
    if(current!==version)return
    threshold.value=initialThreshold(decoded.image.gray);source.value=decoded
  } catch(e) {
    if(current===version){error.value=e instanceof Error?e.message:'Не удалось открыть файл.';busy.value=false}
  }
}
function choose(e:Event) {
  const el=e.target as HTMLInputElement
  void openFile(el.files?.[0]);el.value=''
}
function drop(e:DragEvent){dragging.value=false;void openFile(e.dataTransfer?.files[0])}
async function pasteImage() {
  const current=version
  error.value=''
  try {
    const file=await readClipboardImage()
    if(current!==version)return
    if(file)await openFile(file)
    else error.value='Скопируйте картинку или файл PNG/JPEG и нажмите Ctrl+V в этом окне.'
  } catch(e) {
    if(current===version)error.value=e instanceof Error?e.message:String(e)
  }
}
function setMode(value:ImageMode) {
  marking.value=false
  mode.value=value
  if(value==='silhouette')tool.value='outline'
}
function setTool(value:ImageRegion['kind']) {
  marking.value=false
  tool.value=value
  if(value!=='outline'&&mode.value==='silhouette')mode.value='edges'
}
function toggleInvert() {
  if(!source.value)return
  invert.value=!invert.value
  const gray=source.value.image.gray
  threshold.value=initialThreshold(invert.value?gray.map(x=>255-x):gray)
}
function point(e:PointerEvent,clamp=false):PenPoint|undefined {
  const transform=original.value?.getScreenCTM(),image=source.value?.image
  if(!transform||!image)return
  const {x,y}=new DOMPoint(e.clientX,e.clientY).matrixTransform(transform.inverse())
  if(!clamp&&(x<0||x>image.width||y<0||y>image.height))return
  return [Math.max(0,Math.min(image.width,x)),Math.max(0,Math.min(image.height,y))]
}
function startSelection(e:PointerEvent) {
  if(e.button!==0||!e.isPrimary||(tool.value==='all'&&!marking.value))return
  const next=point(e)
  if(!next)return
  if(tool.value==='crop'||marking.value){
    original.value?.setPointerCapture(e.pointerId)
    anchor={id:e.pointerId,point:next};draftCrop.value=cropBetween(next,next)
    return
  }
  if(closed.value||points.value.length>=200)return
  const first=points.value[0],scale=original.value?.getScreenCTM()?.a??1
  if(first&&points.value.length>=3&&Math.hypot(first[0]-next[0],first[1]-next[1])*scale<10)closed.value=true
  else points.value=[...points.value,next]
}
function moveSelection(e:PointerEvent) {
  if(anchor?.id!==e.pointerId)return
  const next=point(e,true)
  if(next)draftCrop.value=cropBetween(anchor.point,next)
}
function finishSelection(e:PointerEvent) {
  if(anchor?.id!==e.pointerId)return
  moveSelection(e)
  if(draftCrop.value&&draftCrop.value.width>=4&&draftCrop.value.height>=4){
    if(marking.value)labels.value=[...labels.value,draftCrop.value]
    else crop.value=draftCrop.value
  }
  cancelSelection()
}
function cancelSelection(){anchor=undefined;draftCrop.value=undefined}
function undoPoint() {
  if(closed.value)closed.value=false
  else points.value=points.value.slice(0,-1)
}
function clearArea() {
  if(tool.value==='outline'){points.value=[];closed.value=false}
  else crop.value=undefined
}
watch([source,region,tool,mode,threshold,details,clean,shade,invert,fast,smooth,gap,labels,detail],([decoded,area,selection,format,level,edgeLevel,filter,withShadows,reversed,faster,soften,bridge,boxes,dense],_,onCleanup)=>{
  if(!decoded)return
  const current=version
  drawing.value=undefined;error.value='';busy.value=false
  if(selection!=='all'&&selection!==area.kind)return
  busy.value=true
  let worker:Worker|undefined,active=true
  function fail(message:string){if(active&&current===version){error.value=message;busy.value=false}}
  const timer=setTimeout(()=>{
    try {
      worker=new Worker(new URL('./trace.worker.ts',import.meta.url),{type:'module'})
      worker.onmessage=(event:MessageEvent<TracePreview|{error:string}>)=>{
        if(active&&current===version){
          if('error' in event.data)error.value=event.data.error
          else {joined.value=event.data.joined??0;drawing.value=event.data.drawing;hatchCount.value=event.data.hatchCount;omitted.value=event.data.omitted??0}
          busy.value=false
        }
        worker?.terminate()
      }
      worker.onerror=()=>{fail('Обработка прервалась. Попробуйте снова выбрать файл.');worker?.terminate()}
      worker.postMessage({image:decoded.image,region:area,mode:format,invert:reversed,fast:faster,gap:bridge,labels:boxes,
        options:{detail:dense,smooth:soften,threshold:format==='edges'?Math.round(80+edgeLevel*1.62):level,clean:filter,shade:format==='ink'&&withShadows,simplifyDense:true}})
    } catch {fail('Не удалось обработать изображение.');worker?.terminate()}
  },100)
  onCleanup(()=>{active=false;clearTimeout(timer);worker?.terminate()})
})
</script>

<template>
  <dialog ref="dialog" class="image-dialog photo-dialog" aria-labelledby="image-title" @cancel.prevent="emit('close')">
    <header class="welcome-head"><h2 id="image-title">Рисунок из файла</h2><button class="dismiss" aria-label="Закрыть импорт" @click="emit('close')">×</button></header>
    <label class="image-file" :class="{over:dragging,loaded:source}" @dragover.prevent="dragging=true" @dragleave="dragging=false" @drop.prevent="drop">
      <input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" aria-label="Выбрать файл рисунка" @change="choose">
      <strong>{{filename||'Выбрать или перетащить фото или рисунок'}}</strong><span>{{source?'Заменить файл':'PNG, JPEG · до 12 МБ'}}</span>
    </label>
    <button type="button" class="link-btn clipboard-button" @click="pasteImage">Вставить из буфера · Ctrl+V</button>
    <template v-if="source">
      <div class="photo-tools" role="group" aria-label="Что перевести в штрихи">
        <button v-for="(label,key) in modes" :key="key" :aria-pressed="mode===key" @click="setMode(key)">{{label}}</button>
      </div>
      <div class="image-comparison">
        <figure>
          <figcaption>Исходник</figcaption>
          <div class="image-stage">
            <svg ref="original" :class="{selecting:marking||tool!=='all'}" :viewBox="imageBox" role="img" aria-label="Фото для выделения"
              @pointerdown="startSelection" @pointermove="moveSelection" @pointerup="finishSelection" @pointercancel="cancelSelection" @lostpointercapture="cancelSelection">
              <image :href="source.preview" :width="source.image.width" :height="source.image.height"/>
              <path v-if="mask" :d="mask" fill="rgba(0,0,0,.53)" fill-rule="evenodd"/>
              <g v-if="tool==='all'&&mode==='ink'">
                <rect v-for="(box,i) in labels" :key="i" v-bind="box" stroke="#087b54" stroke-width="1.5" vector-effect="non-scaling-stroke" fill="#48d8a433"/>
              </g>
              <rect v-if="overlayCrop" v-bind="overlayCrop" class="selection-line" fill="none"/>
              <path v-if="tool==='outline'&&points.length" :d="penPath(points)+(closed?'Z':'')" class="selection-line" fill="none"/>
              <circle v-for="([x,y],i) in tool==='outline'&&!closed?points:[]" :key="i" :cx="x" :cy="y" :r="source.image.width*.008" :class="{'first-point':!i}" class="outline-point"/>
            </svg>
          </div>
          <div class="photo-tools area-tools" role="group" aria-label="Область фото">
            <button v-for="(label,key) in tools" :key="key" :aria-pressed="tool===key" @click="setTool(key)">{{label}}</button>
          </div>
          <div v-if="tool==='all'&&mode==='ink'" class="inline">
            <button class="link-btn" :aria-pressed="marking" @click="marking=!marking">{{marking?'Готово · подписи':'Сохранить мелкие подписи'}}</button>
            <button v-if="labels.length" class="link-btn" @click="labels=labels.slice(0,-1)">Убрать рамку</button>
          </div>
          <p v-if="marking" class="meta">Обведите каждую подпись рамкой. Студия подберёт порог для неё и сохранит мелкие линии в первую очередь.</p>
          <p v-if="tool==='crop'" class="meta">Протяните рамку вокруг нужной части фото.</p>
          <p v-if="tool==='outline'&&!closed" class="meta">Ставьте точки по краю фигуры и нажмите первую точку, чтобы замкнуть контур.</p>
          <div v-if="(tool==='crop'&&crop)||(tool==='outline'&&points.length)" class="area-actions">
            <button v-if="tool==='outline'&&!closed" class="quiet" :disabled="points.length<3" @click="closed=true">Замкнуть контур</button>
            <button v-if="tool==='outline'" class="link-btn" @click="undoPoint">{{closed?'Разомкнуть':'Убрать точку'}}</button>
            <button class="link-btn" @click="clearArea">Сбросить выделение</button>
          </div>
        </figure>
        <figure>
          <figcaption>Ход пера</figcaption>
          <div class="image-stage" :aria-busy="busy">
            <svg v-if="drawing" :viewBox="'0 0 '+drawing.width+' '+drawing.height" role="img" aria-label="Предпросмотр штрихов" fill="none" stroke="#26343d" stroke-linecap="round" stroke-linejoin="round">
              <path v-for="(line,i) in drawing.strokes" :key="i" :d="penPath(line)" stroke-width="1.25" vector-effect="non-scaling-stroke"/>
            </svg>
            <span v-else>{{busy?'Ищем штрихи…':tool==='outline'&&!closed?'Замкните контур на исходнике':tool==='crop'&&!crop?'Выделите область на исходнике':'Нет результата'}}</span>
          </div>
          <template v-if="mode==='ink'">
            <label class="range-label" for="trace-threshold">Порог яркости <output>{{threshold}}</output></label>
            <input id="trace-threshold" type="range" min="0" max="254" v-model.number="threshold">
            <div class="range-ends"><span>Темнее</span><span>Светлее</span></div>
            <div class="trace-checks"><label class="check"><input :checked="invert" type="checkbox" @change="toggleInvert">Инвертировать</label>
              <label class="check"><input v-model="shade" type="checkbox">Штриховать тени</label></div>
          </template>
          <template v-if="mode==='edges'">
            <label class="range-label" for="trace-details">Детализация <output>{{details}}%</output></label>
            <input id="trace-details" type="range" min="0" max="100" v-model.number="details">
            <div class="range-ends"><span>Главные края</span><span>Мелкие детали</span></div>
          </template>
          <label v-if="mode!=='silhouette'" class="check clean-check"><input v-model="clean" type="checkbox">Убирать мелкие точки</label>
          <label v-if="mode!=='silhouette'" class="check clean-check"><input v-model="fast" type="checkbox">Быстрее · убрать короткие штрихи</label>
          <div v-if="mode!=='silhouette'">
            <label class="check clean-check"><input v-model="detail" type="checkbox">Сохранить больше деталей схемы</label>
            <label class="check clean-check"><input v-model="smooth" type="checkbox">Сгладить ступеньки на кривых</label>
            <label class="range-label" for="trace-gap">Соединять разрывы <output>{{gap?gap+' пикс.':'Выкл.'}}</output></label>
            <input id="trace-gap" type="range" min="0" max="16" step="1" v-model.number="gap">
            <p v-if="gap" class="meta">Добавлено соединений: {{joined}}. Проверьте линии между деталями и подписями.</p>
          </div>
          <p v-else class="meta photo-note">В режиме «Силуэт» перо рисует выделенный внешний контур.</p>
        </figure>
      </div>
    </template>
    <div v-if="error" class="output-error" role="alert"><strong>Не удалось подготовить рисунок</strong><p>{{error}}</p><p v-if="source">Попробуйте «Рисунок» на светлом фоне или обрежьте лишние детали.</p></div>
    <p v-if="drawing&&omitted" class="meta">Упрощено для плоттера · пропущено коротких штрихов: {{omitted}}.</p>
    <footer>
      <span class="meta" role="status">{{drawing?'Штрихов: '+drawing.strokes.length+(mode==='ink'&&shade?' · для теней: '+hatchCount:''):busy?'Обработка…':''}}</span>
      <button class="quiet" @click="emit('close')">Отмена</button>
      <button class="primary" :disabled="!drawing||busy" @click="drawing&&emit('apply',drawing)">На лист</button>
    </footer>
  </dialog>
</template>

<style scoped>
.photo-dialog {width:min(970px,calc(100% - 24px))}
.photo-dialog .image-file {margin-top:10px}
.clipboard-button {margin-top:5px}
.image-file.loaded {display:flex;justify-content:space-between;gap:8px;align-items:center;text-align:left;padding:8px 12px}
.photo-tools,.area-actions,.trace-checks {display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.photo-tools {margin-top:12px}
.photo-tools button {border:1px solid var(--line);border-radius:18px;min-height:38px;padding:5px 11px;color:var(--muted);font-size:.86rem;font-weight:620}
.photo-tools button[aria-pressed=true] {color:var(--accent);border-color:var(--accent);background:var(--tint)}
.photo-dialog .image-stage {height:clamp(155px,38vh,365px);padding:5px}
.photo-dialog .image-comparison {align-items:start}
.selecting {cursor:crosshair;touch-action:none}
.selection-line {stroke:#f8da73;stroke-width:2;vector-effect:non-scaling-stroke}
.outline-point {fill:#f8da73;stroke:#33280f;stroke-width:1;vector-effect:non-scaling-stroke}
.first-point {fill:white}
.area-tools,.area-actions,.photo-dialog .range-label,.photo-note {margin-top:9px}
.area-tools+.meta {margin-top:7px}
.trace-checks .check,.clean-check {margin:7px 0;font-size:.86rem}
.photo-dialog footer {position:sticky;bottom:0;padding-block:8px;background:var(--surface)}
@media(max-width:620px) {
  .photo-dialog .image-comparison {grid-template-columns:1fr}
  .photo-dialog .image-stage {height:clamp(155px,34vh,270px)}
}
</style>
