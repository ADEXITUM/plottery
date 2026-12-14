<script setup lang="ts">
import {computed,ref,shallowRef,watch,onMounted,onBeforeUnmount} from 'vue'
import {initialThreshold,type TracePreview} from './trace'
import {readDrawing} from './decode'
import {cropBetween,type CropRect,type ImageMode,type ImageRegion} from './photo'
import {listenForImagePaste,readClipboardImage} from './clipboard'
import Icon from '../../components/Icon.vue'
import {estimateSeconds,approximate} from '../../plotter/timing'
import {printSpeed} from '../../plotter/print-speed'
import type {RouteMode} from './trace.worker'
import {penPath} from '../../rendering/sketch'
import type {PenPoint,TracedDrawing} from '../../data/model'

const emit=defineEmits<{apply:[drawing:TracedDrawing];close:[]}>()
const props=defineProps<{initialFile?:File}>()
const dialog=ref<HTMLDialogElement>(),original=ref<SVGSVGElement>()
const source=shallowRef<Awaited<ReturnType<typeof readDrawing>>>(),drawing=shallowRef<TracedDrawing>()
const filename=ref(''),threshold=ref(160),details=ref(42),clean=ref(true),shade=ref(false),invert=ref(false),fast=ref(false)
const detail=ref(false),smooth=ref(true),gap=ref(0),joined=ref(0)
const showBridges=ref(false),bridges=shallowRef<PenPoint[][]>([])
const zoomLabel=ref(false),offset=shallowRef<PenPoint>([0,0])
const previewBox=computed(()=>{
  const d=drawing.value,box=zoomLabel.value?labels.value.at(-1):undefined
  if(!d)return ''
  if(box&&mode.value==='ink'&&tool.value==='all'){
    return [box.x-offset.value[0]-4,box.y-offset.value[1]-4,box.width+8,box.height+8].join(' ')
  }
  return [0,0,d.width,d.height].join(' ')
})
const strategy=ref<RouteMode>('nearby'),labelLevel=ref(0)
const strategies={nearby:'По расстоянию',groups:'Плотные группы',single:'Один контур'}
const estimated=computed(()=>{
  const d=drawing.value
  if(!d)return ''
  return approximate(estimateSeconds(d.strokes,printSpeed.value,Math.min(.36,115/d.width,68/d.height)))
})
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
  zoomLabel.value=false;showBridges.value=false
  labels.value=[];marking.value=false;gap.value=0;joined.value=0;labelLevel.value=0;strategy.value='nearby'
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
  marking.value=false;zoomLabel.value=false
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
    if(marking.value){
      const box=draftCrop.value,x=Math.floor(box.x),y=Math.floor(box.y)
      labels.value=[...labels.value,{x,y,width:Math.ceil(box.x+box.width)-x,height:Math.ceil(box.y+box.height)-y}]
    }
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
const labelRegions=computed(()=>{
  const file=source.value
  if(!file||mode.value!=='ink'||tool.value!=='all')return []
  return labels.value.map(box=>({...box,image:file.labelRegion(box.x,box.y,box.width,box.height)}))
})
watch([source,region,tool,mode,threshold,details,clean,shade,invert,fast,smooth,gap,labelRegions,detail,strategy,labelLevel],([decoded,area,selection,format,level,edgeLevel,filter,withShadows,reversed,faster,soften,bridge,boxes,dense,route,adjustment],_,onCleanup)=>{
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
          else {
            const result=event.data
            bridges.value=result.bridges??[];offset.value=result.offset
            joined.value=result.joined??0;drawing.value=result.drawing
            hatchCount.value=result.hatchCount;omitted.value=result.omitted??0
          }
          busy.value=false
        }
        worker?.terminate()
      }
      worker.onerror=()=>{fail('Обработка прервалась. Попробуйте снова выбрать файл.');worker?.terminate()}
      worker.postMessage({image:decoded.image,region:area,mode:format,invert:reversed,fast:faster,gap:bridge,labels:boxes,strategy:route,labelLevel:adjustment,
        options:{detail:dense,smooth:soften,threshold:format==='edges'?Math.round(80+edgeLevel*1.62):level,clean:filter,shade:format==='ink'&&withShadows,simplifyDense:true}})
    } catch {fail('Не удалось обработать изображение.');worker?.terminate()}
  },100)
  onCleanup(()=>{active=false;clearTimeout(timer);worker?.terminate()})
})
</script>

<template>
  <dialog ref="dialog" class="image-dialog photo-dialog" aria-labelledby="image-title" @cancel.prevent="emit('close')">
    <header class="welcome-head"><h2 id="image-title">Рисунок из файла</h2><button class="dismiss" aria-label="Закрыть импорт" @click="emit('close')">×</button></header>
    <div class="photo-body">
      <div class="file-row"><label class="image-file" :class="{over:dragging,loaded:source}" @dragover.prevent="dragging=true" @dragleave="dragging=false" @drop.prevent="drop">
        <input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" aria-label="Выбрать файл рисунка" @change="choose">
        <strong>{{filename||'Выбрать или перетащить фото или рисунок'}}</strong><span>{{source?'Заменить файл':'PNG, JPEG · до 12 МБ'}}</span>
      </label>
      <button type="button" class="link-btn clipboard-button" @click="pasteImage">Вставить из буфера · Ctrl+V</button></div>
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
            <div v-if="tool==='all'&&mode==='ink'" class="label-tools">
              <button class="link-btn" :aria-pressed="marking" @click="marking=!marking">{{marking?'Готово · подписи':'Сохранить мелкие подписи'}}</button>
              <button v-if="labels.length" class="link-btn" :aria-pressed="zoomLabel" @click="zoomLabel=!zoomLabel">{{zoomLabel?'Весь рисунок':'Увеличить подпись'}}</button>
              <button v-if="labels.length" class="danger-btn" @click="labels=labels.slice(0,-1)">Убрать рамку</button>
            </div>
            <p v-if="marking" class="meta">Обведите только буквы, оставив небольшой отступ. Для каждой подписи можно добавить рамку.</p>
            <div v-if="labelRegions.length" class="label-detail">
              <label class="range-label" for="label-level">Чёткость подписей · {{labels.length}} <output>{{labelLevel>0?'+':''}}{{labelLevel}}</output></label>
              <input id="label-level" type="range" min="-45" max="45" step="3" v-model.number="labelLevel">
              <div class="range-ends"><span>Тоньше</span><span>Вернуть бледные штрихи</span></div>
            </div>
            <p v-if="tool==='crop'" class="meta">Протяните рамку вокруг нужной части фото.</p>
            <p v-if="tool==='outline'&&!closed" class="meta">Ставьте точки по краю фигуры и нажмите первую точку, чтобы замкнуть контур.</p>
            <div v-if="(tool==='crop'&&crop)||(tool==='outline'&&points.length)" class="area-actions">
              <button v-if="tool==='outline'&&!closed" class="quiet" :disabled="points.length<3" @click="closed=true">Замкнуть контур</button>
              <button v-if="tool==='outline'" class="danger-btn" @click="undoPoint">{{closed?'Разомкнуть':'Убрать точку'}}</button>
              <button class="danger-btn" @click="clearArea">Сбросить выделение</button>
            </div>
            <div v-if="mode!=='silhouette'" class="routing">
              <strong>Маршрут пера</strong>
              <div class="photo-tools" role="group" aria-label="Маршрут пера">
                <button v-for="(label,key) in strategies" :key="key" :aria-pressed="strategy===key" @click="strategy=key">{{label}}</button>
              </div>
              <template v-if="strategy==='nearby'">
                <label class="range-label" for="trace-gap">Соединять разрывы <output>{{gap?gap+' пикс.':'Выкл.'}}</output></label>
                <input id="trace-gap" type="range" min="0" max="16" step="1" v-model.number="gap">
              </template>
              <p v-else-if="strategy==='groups'" class="meta">Эксперимент · соединяем соседние линии в плотных участках. Обведите подписи для защиты.</p>
              <p v-else class="meta route-warning">Эксперимент · перо проведёт линии даже через пустоты. Рамки подписей разделяют маршрут. Пауза возможна только после завершения штриха.</p>
            </div>
          </figure>
          <figure>
            <figcaption>Ход пера</figcaption>
            <div class="image-stage" :aria-busy="busy">
              <svg v-if="drawing" :viewBox="previewBox" role="img" aria-label="Предпросмотр штрихов" fill="none" stroke="#26343d" stroke-linecap="round" stroke-linejoin="round">
                <path v-for="(line,i) in drawing.strokes" :key="i" :d="penPath(line)" stroke-width="1.25" vector-effect="non-scaling-stroke"/>
                <path v-if="showBridges&&bridges.length" :d="bridges.map(penPath).join('')" stroke="#e34816" stroke-width="2" vector-effect="non-scaling-stroke"/>
              </svg>
              <span v-else>{{busy?'Ищем штрихи…':tool==='outline'&&!closed?'Замкните контур на исходнике':tool==='crop'&&!crop?'Выделите область на исходнике':'Нет результата'}}</span>
            </div>
            <label v-if="drawing&&bridges.length" class="check bridge-key"><input type="checkbox" v-model="showBridges">Подсветить перемычки · {{bridges.length}}</label>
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
            <div v-if="mode!=='silhouette'" class="options-grid">
              <label class="check"><input v-model="smooth" type="checkbox">Сгладить ступеньки на кривых</label>
              <label class="check"><input v-model="clean" type="checkbox">Убирать мелкие точки</label>
              <label class="check"><input v-model="detail" type="checkbox">Сохранить больше деталей схемы</label>
              <label class="check"><input v-model="fast" type="checkbox">Убрать короткие штрихи</label>
            </div>
            <p v-else class="meta photo-note">В режиме «Силуэт» перо рисует выделенный внешний контур.</p>
          </figure>
        </div>
      </template>
      <div v-if="error" class="output-error" role="alert"><strong>Не удалось подготовить рисунок</strong><p>{{error}}</p><p v-if="source">Попробуйте «Рисунок» на светлом фоне или обрежьте лишние детали.</p></div>
    </div>
    <footer>
      <div class="result" role="status">
        <template v-if="drawing">
          <strong :title="printSpeed==='fast'?'Быстрая скорость, исходный размер':'Обычная скорость, исходный размер'"><Icon name="clock"/> {{estimated}}</strong>
          <span>Штрихов: {{drawing.strokes.length}}<template v-if="mode==='ink'&&shade"> · для теней: {{hatchCount}}</template></span>
          <small v-if="joined">Соединено: {{joined}}</small>
          <small v-if="omitted">Пропущено коротких штрихов: {{omitted}}</small>
        </template>
        <span v-else-if="busy">Обработка…</span>
      </div>
      <button class="quiet" @click="emit('close')">Отмена</button>
      <button class="primary" :disabled="!drawing||busy" @click="drawing&&emit('apply',drawing)">На лист</button>
    </footer>
  </dialog>
</template>

<style scoped>
.photo-dialog {width:min(970px,calc(100% - 24px));padding-block:14px 10px}
.photo-dialog[open]{display:flex;flex-direction:column;overflow:hidden}
.photo-body{min-height:0;overflow:auto;overscroll-behavior:contain;margin-inline:-6px;padding-inline:6px}
.photo-dialog .welcome-head{flex:none}
.photo-dialog .file-row{margin-top:6px}

.file-row,.label-tools,.result,.result strong{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.file-row,.label-tools{margin-top:10px}
.file-row .image-file{flex:1;min-width:160px}
.routing{margin-top:14px;font-size:.9rem;border-top:1px solid var(--line);padding-top:10px}
.routing .photo-tools{margin-top:6px}
.routing .photo-tools button{min-height:32px;font-size:.8rem;padding:5px 9px;border-radius:8px}
.routing p{margin:7px 0}
.bridge-key{margin:10px 0 0;font-size:.85rem}
.bridge-key::after{content:'';height:3px;width:20px;background:#e34816;border-radius:3px}
.route-warning{padding:8px;background:var(--tint);border-radius:8px;color:var(--text)}
.options-grid,.trace-checks{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.options-grid .check,.trace-checks .check{margin:0;font-size:.85rem;line-height:1.35}
.photo-dialog .trace-checks{display:grid;margin-block:10px}
.result{font-size:.85rem;margin-right:auto;color:var(--muted);gap:4px 12px}
.result strong{color:var(--accent);font-size:.95rem;font-variant-numeric:tabular-nums}
.result small{font-size:.8rem}
.photo-dialog footer{border-top:1px solid var(--line)}
@media(max-width:740px){.options-grid,.trace-checks{grid-template-columns:1fr}}

.clipboard-button {margin-top:5px}
.image-file.loaded {display:flex;justify-content:space-between;gap:8px;align-items:center;text-align:left;padding:8px 12px}
.photo-tools,.area-actions,.trace-checks {display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.photo-tools {margin-top:12px}
.photo-tools button {border:1px solid var(--line);border-radius:18px;min-height:38px;padding:5px 11px;color:var(--muted);font-size:.86rem;font-weight:620}
.photo-tools button[aria-pressed=true] {color:var(--accent);border-color:var(--accent);background:var(--tint)}
.photo-dialog .image-stage {height:clamp(155px,32vh,365px);padding:5px}
.photo-dialog .image-comparison {align-items:start}
.selecting {cursor:crosshair;touch-action:none}
.selection-line {stroke:#f8da73;stroke-width:2;vector-effect:non-scaling-stroke}
.outline-point {fill:#f8da73;stroke:#33280f;stroke-width:1;vector-effect:non-scaling-stroke}
.first-point {fill:white}
.area-tools,.area-actions,.photo-dialog .range-label,.photo-note {margin-top:9px}
.area-tools+.meta {margin-top:7px}

.photo-dialog footer {flex:none;margin-top:4px;padding-top:8px;background:var(--surface)}
@media(min-width:800px) and (max-height:780px){
  .photo-dialog .image-stage{height:clamp(155px,29vh,225px)}
  .photo-dialog .image-comparison,.photo-dialog .photo-tools,.photo-dialog .routing {margin-block:6px}
  .photo-dialog .routing{padding-top:5px}
  .photo-dialog .photo-tools button{min-height:30px;padding-block:4px}
  .photo-dialog .range-label,.photo-dialog .label-tools{margin-top:5px}
  .photo-dialog .trace-checks{margin-block:6px}
  .photo-dialog .file-row{margin-top:2px}
}
@media(max-width:620px) {
  .photo-dialog .image-comparison {grid-template-columns:1fr}
  .photo-dialog footer{flex-wrap:wrap;justify-content:end}
  .result{width:100%}
  .photo-dialog .image-stage {height:clamp(155px,34vh,270px)}
}
</style>
