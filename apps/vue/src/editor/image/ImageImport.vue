<script setup lang="ts">
import {computed,nextTick,ref,shallowRef,watch,onMounted,onBeforeUnmount} from 'vue'
import {initialThreshold,type TracePreview} from './trace'
import {readDrawing} from './decode'
import {useImageSelection} from './selection'
import ImageHint from './ImageHint.vue'
import {listenForImagePaste,readClipboardImage} from './clipboard'
import Icon from '../../components/Icon.vue'
import {estimateSeconds,approximate,duration} from '../../plotter/timing'
import {printSpeed} from '../../plotter/print-speed'
import type {RouteMode,TraceRequest} from './process'
import {groupDetail,photoThreshold,type Choice,type Preset,type TraceSource} from './suggest'
import {imageScale,type FigureSpace} from '../../rendering/figure-size'
import {penPath} from '../../rendering/sketch'
import {saveOriginal,getOriginal,originals,originalId as hashOriginal,type Original} from '../../data/originals'
import {validRecipe,type ImageRecipe} from '../../data/image-recipe'
import {useLocalOption} from '../../data/local-option'
import type {PenPoint,TracedDrawing} from '../../data/model'

const emit=defineEmits<{apply:[drawing:TracedDrawing];close:[]}>()
const props=defineProps<{initialFile?:File;initialDrawing?:TracedDrawing;space:FigureSpace}>()
const dialog=ref<HTMLDialogElement>()
const imageAdded=useLocalOption('plottery.image-added')
const source=shallowRef<Awaited<ReturnType<typeof readDrawing>>>(),drawing=shallowRef<TracedDrawing>()
const filename=ref(''),threshold=ref(160),details=ref(42),clean=ref(true),shade=ref(false),invert=ref(false),fast=ref(false)
const detail=ref(false),smooth=ref(true),gap=ref(0),joined=ref(0)
const showBridges=ref(false),bridges=shallowRef<PenPoint[][]>([])
const original=ref<SVGSVGElement>()
const {tool,mode,region,instrument,points,closed,draft,frames,active,mask,zoom,view,
  magnify,focus,wheel,setMode,setTool,selectInstrument,undo,shortcut,remove,edit,
  start,move,finish,cancel,canUndo,canPan,snapshot,restore}=useImageSelection(source,original)
const offset=shallowRef<PenPoint>([0,0])
const previewBox=computed(()=>{
  const d=drawing.value
  if(!d)return ''
  const [x,y,w,h]=view.value
  return zoom.value>1?[x-offset.value[0],y-offset.value[1],w,h].join(' '):[0,0,d.width,d.height].join(' ')
})
const strategy=ref<RouteMode>('nearby'),labelLevel=ref(0)
const strategies={nearby:'По расстоянию',groups:'Плотные группы',single:'Один контур'}
const estimated=computed(()=>{
  const d=drawing.value
  if(!d)return ''
  return approximate(estimateSeconds(d.strokes,printSpeed.value,imageScale(d,props.space)))
})
const busy=ref(false),error=ref(''),dragging=ref(false),hatchCount=ref(0),omitted=ref(0)
const names={ink:'Рисунок',labels:'С подписями',edges:'Детали фото',groups:'Плотные группы · '+groupDetail+'%'}
const manualModes=['ink','edges'] as const
const choices=shallowRef<Choice[]>([]),preferred=ref<Preset>(),manual=ref(false)
const selected=computed(()=>{
  const list=choices.value,chosen=list.find(c=>c.preset===preferred.value)
  if(chosen)return chosen
  const best=list.find(c=>c.recommended)??list[0]
  // Keep the simpler route when the difference is below the displayed precision.
  return best&&approximate(best.seconds)===approximate(list[0].seconds)?best:list[0]
})
function display(result:TracePreview){
  bridges.value=result.bridges??[];offset.value=result.offset
  joined.value=result.joined??0;drawing.value=result.drawing
  hatchCount.value=result.hatchCount;omitted.value=result.omitted??0
}
function useChoice(choice:Choice){
  const {preset,preview}=choice
  const groups=preset==='groups'
  mode.value=preset==='edges'||groups?'edges':'ink'
  if(mode.value==='ink')threshold.value=choice.threshold
  details.value=groups?groupDetail:42;clean.value=preset!=='labels';detail.value=preset==='labels'
  fast.value=mode.value==='edges';invert.value=choice.invert;shade.value=false;smooth.value=true
  strategy.value=groups?'groups':'nearby';gap.value=0;error.value=''
  display(preview)
}
function selectChoice(choice:Choice){
  preferred.value=choice.preset
  manual.value=false
  useChoice(choice)
}
function resetChoices(){
  preferred.value=undefined;manual.value=false
  if(mode.value==='silhouette')setMode('ink')
}
function manualMode(value:'ink'|'edges'){
  manual.value=true;setMode(value)
  if(value==='ink')fast.value=false
}
const tools={all:'Всё фото',crop:'Обрезать',outline:'Обвести объект'}
let version=0
function handleUndo(e:KeyboardEvent){
  if(dialog.value?.open&&!dialog.value.querySelector('dialog[open]'))shortcut(e)
}
let stopPaste:(()=>void)|undefined
onMounted(()=>{
  const modal=dialog.value!
  modal.showModal()
  window.addEventListener('keydown',handleUndo,true)
  stopPaste=listenForImagePaste(modal,()=>modal.open&&!modal.querySelector('dialog[open]'),file=>void openFile(file),message=>{error.value=message})
  if(props.initialFile)void openFile(props.initialFile)
  else if(props.initialDrawing?.originalId)void reopen(props.initialDrawing.originalId)
})
onBeforeUnmount(()=>{version++;stopPaste?.();window.removeEventListener('keydown',handleUndo,true)})

let originalFile:File|undefined
const keepOriginal=ref(true)
const library=shallowRef<Original[]>(),notice=ref('')
function savedMode(entry:Original){
  const saved=entry.recipe
  if(!saved)return 'Оригинал'
  if(saved.preset&&Object.hasOwn(names,saved.preset))return names[saved.preset]
  return saved.mode==='silhouette'?'Силуэт':'Свои настройки'
}
async function listOriginals(){
  if(library.value){library.value=undefined;return}
  try{library.value=await originals()}
  catch{notice.value='Не удалось открыть библиотеку. Выберите файл на компьютере.'}
}
function fromLibrary(entry:Original,recipe=entry.recipe){
  return openFile(new File([entry.blob],entry.name,{type:entry.blob.type}),recipe,entry.id)
}
async function reopen(id:string){
  const current=++version
  busy.value=true
  try{
    const entry=await getOriginal(id)
    if(current!==version)return
    if(!entry)throw Error()
    await fromLibrary(entry,props.initialDrawing?.recipe)
  }catch{
    if(current===version){
      busy.value=false
      notice.value='Оригинал недоступен. Выберите тот же файл, чтобы восстановить настройки. Штрихи на листе сохранены.'
    }
  }
}
function settings():ImageRecipe{
  const {width,height}=source.value!.image
  return {version:1,width,height,...snapshot(),preset:manual.value||mode.value==='silhouette'?undefined:selected.value?.preset,
    threshold:threshold.value,details:details.value,clean:clean.value,shade:shade.value,invert:invert.value,
    fast:fast.value,detail:detail.value,smooth:smooth.value,gap:gap.value,labelLevel:labelLevel.value,strategy:strategy.value}
}
function restoreSettings(saved:ImageRecipe){
  const {width,height}=source.value!.image
  if(!validRecipe(saved,width,height)){
    notice.value='Настройки не подходят к этому изображению. Проверьте новую обводку.'
    return
  }
  // Vue proxies from the document cannot cross the Worker boundary.
  restore(JSON.parse(JSON.stringify(saved)))
  preferred.value=saved.preset;manual.value=!saved.preset
  threshold.value=saved.threshold;details.value=saved.details;clean.value=saved.clean
  shade.value=saved.shade;invert.value=saved.invert;fast.value=saved.fast
  detail.value=saved.detail;smooth.value=saved.smooth;gap.value=saved.gap
  labelLevel.value=saved.labelLevel;strategy.value=saved.strategy
}
async function apply(){
  if(!drawing.value||busy.value)return
  const value=drawing.value,current=version
  busy.value=true
  try{
    const recipe=keepOriginal.value?settings():undefined
    const originalId=recipe&&originalFile?await saveOriginal(originalFile,recipe):undefined
    if(version===current){
      imageAdded.value=true
      await nextTick()
      if(version===current)emit('apply',{...value,originalId,recipe})
    }
  }catch{
    error.value='Не удалось сохранить оригинал. Освободите место или снимите отметку о сохранении оригинала.'
  }finally{if(version===current)busy.value=false}
}

async function openFile(file?:File,recipe?:ImageRecipe,id?:string) {
  if(!file)return
  const current=++version
  library.value=undefined;notice.value=''
  source.value=undefined;drawing.value=undefined;error.value='';busy.value=true;filename.value=file.name
  showBridges.value=false;gap.value=0;joined.value=0;labelLevel.value=0;strategy.value='nearby'
  resetChoices();choices.value=[];invert.value=false;clean.value=true;smooth.value=true
  fast.value=false;detail.value=false;shade.value=false;details.value=42
  try {
    const decoded=await readDrawing(file)
    const previous=props.initialDrawing
    if(previous?.recipe&&!id&&previous.originalId===await hashOriginal(file))recipe=previous.recipe
    if(current!==version)return
    originalFile=file
    threshold.value=initialThreshold(decoded.image.gray);source.value=decoded
    if(recipe)restoreSettings(recipe)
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
function toggleInvert() {
  if(!source.value)return
  invert.value=!invert.value
  const gray=source.value.image.gray
  threshold.value=initialThreshold(invert.value?gray.map(x=>255-x):gray)
}
const labelRegions=computed(()=>{
  const file=source.value
  if(!file)return []
  return frames.value.filter(f=>f.kind==='label').map(box=>({
    ...box,image:file.labelRegion(box.x,box.y,box.width,box.height)
  }))
})
const area=computed<TraceSource|undefined>(()=>{
  if(!source.value||tool.value!==region.value.kind)return
  return {
    image:source.value.image,region:region.value,labels:labelRegions.value,excluded:frames.value.filter(f=>f.kind==='exclude'),
    labelLevel:labelLevel.value,space:props.space,speed:printSpeed.value,
  }
})
watch(area,()=>{choices.value=[]},{flush:'sync'})
const request=computed<TraceRequest|TraceSource|undefined>(()=>{
  if(!area.value)return
  if(mode.value!=='silhouette'&&!manual.value)return area.value
  return {
    ...area.value,mode:mode.value,invert:invert.value,fast:fast.value,gap:gap.value,strategy:strategy.value,
    options:{
      detail:detail.value,smooth:smooth.value,clean:clean.value,simplifyDense:true,
      threshold:mode.value==='edges'?photoThreshold(details.value):threshold.value,
      shade:mode.value==='ink'&&shade.value,
    },
  }
})
watch(request,(data,_,onCleanup)=>{
  if(!source.value)return
  const current=version
  drawing.value=undefined;error.value='';busy.value=false
  if(!data)return
  if(!('mode' in data)&&selected.value){useChoice(selected.value);return}
  busy.value=true
  let worker:Worker|undefined,active=true
  function fail(message:string){if(active&&current===version){error.value=message;busy.value=false}}
  const timer=setTimeout(()=>{
    try {
      worker=new Worker(new URL('./trace.worker.ts',import.meta.url),{type:'module'})
      worker.onmessage=(event:MessageEvent<TracePreview|Choice[]|{error:string}>)=>{
        if(active&&current===version){
          if('error' in event.data)error.value=event.data.error
          else if(Array.isArray(event.data)){
            choices.value=event.data
            useChoice(selected.value)
          }else display(event.data)
          busy.value=false
        }
        worker?.terminate()
      }
      worker.onerror=()=>{fail('Обработка прервалась. Попробуйте снова выбрать файл.');worker?.terminate()}
      worker.postMessage(data)
    } catch {fail('Не удалось обработать изображение.');worker?.terminate()}
  },100)
  onCleanup(()=>{active=false;clearTimeout(timer);worker?.terminate()})
})
</script>

<template>
  <dialog ref="dialog" class="image-dialog photo-dialog" :class="{empty:!source}" aria-labelledby="image-title" @cancel.prevent="emit('close')">
    <header class="welcome-head">
      <h2 id="image-title">Рисунок из файла</h2>
      <ImageHint v-if="source" title="Как улучшить рисунок?" link>
        <p><b>Схема из учебника.</b> Сравните «Рисунок» и «С подписями». Второй вариант сохраняет мелкие штрихи и точки. Оценка времени учитывает размер вставки и скорость печати.</p>
        <p><b>Фотография.</b> Попробуйте «Детали фото». Обведите объект по точкам, чтобы убрать фон. «Силуэт» оставит только внешнюю линию.</p>
        <p><b>Мелкий текст.</b> Увеличьте исходник колёсиком и выделите подписи зелёными рамками. Красной рамкой можно убрать лишнее даже внутри обводки.</p>
        <p><b>Быстрая печать.</b> Варианты идут по времени. «Плотные группы» соединяют соседние штрихи при детализации фото 40 %. Включите подсветку перемычек и проверьте границы объектов.</p>
      </ImageHint>
      <button class="dismiss" aria-label="Закрыть импорт" @click="emit('close')">×</button>
    </header>
    <div class="photo-body">
      <div class="file-row"><label class="image-file" :class="{over:dragging,loaded:source}" @dragover.prevent="dragging=true" @dragleave="dragging=false" @drop.prevent="drop">
        <input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" aria-label="Выбрать файл рисунка" @change="choose">
        <strong :title="filename">{{filename||'Выберите файл или перетащите его сюда'}}</strong><span>{{source?'Заменить файл':'PNG, JPEG · до 12 МБ'}}</span>
      </label>
      <button type="button" :class="source?'link-btn':'quiet'" :aria-expanded="!!library" @click="listOriginals">Из библиотеки</button>
      <button type="button" v-if="!source&&!busy&&!imageAdded&&!initialDrawing" class="clipboard-button" @click="pasteImage">Вставить из буфера<span> · Ctrl+V</span></button></div>
      <div v-if="library" class="original-list" role="group" aria-label="Сохранённые оригиналы">
        <p v-if="!library.length" class="meta">Пока нет сохранённых оригиналов.</p>
        <button v-for="entry in library" :key="entry.id" class="quiet" @click="fromLibrary(entry)">
          {{entry.name}} · {{savedMode(entry)}}
        </button>
      </div>
      <p v-if="busy&&!source" role="status" class="meta">Открываем изображение…</p>
      <p v-if="notice" role="status" class="meta">{{notice}}</p>
      <template v-if="source">
        <div class="photo-tools modes" role="group" aria-label="Что перевести в штрихи">
          <button v-for="choice in choices" :key="choice.preset" :aria-label="names[choice.preset]"
            :title="'Прогноз — '+duration(choice.seconds)"
            :aria-description="approximate(choice.seconds)+(choice.recommended?' · По содержимому':'')"
            :aria-pressed="!manual&&choice===selected" :disabled="busy" @click="selectChoice(choice)">
            <strong>{{approximate(choice.seconds)}}</strong>
            <span>{{names[choice.preset]}}<small v-if="choice.recommended" title="Подходит по содержимому"> ★</small></span>
          </button>
          <template v-for="key in manualModes" :key="'manual-'+key">
            <button v-if="!choices.some(c=>c.preset===key)" :aria-pressed="mode===key" @click="manualMode(key)">{{names[key]}}</button>
          </template>
          <button v-if="!choices.length&&(manual||mode==='silhouette')" @click="resetChoices">Подобрать варианты</button>
          <button :aria-pressed="mode==='silhouette'" @click="setMode('silhouette')">Силуэт</button>
          <ImageHint title="Выбор режима">
                  <p>Сначала показаны самые быстрые варианты. Звёздочка отмечает выбор по содержимому без перемычек.</p>
                  <p><b>Плотные группы</b> соединяют близкие штрихи. Проверьте оранжевые линии с подсветкой.</p>
                  <p><b>Рисунок</b> повторяет тёмные линии.</p>
                  <p><b>С подписями</b> сохраняет больше коротких линий и точек. Проверьте буквы в увеличении.</p>
                  <p><b>Детали фото</b> выделяют перепады яркости.</p>
                  <p><b>Силуэт</b> оставляет только обводку. Рамки временно отключены.</p>
                </ImageHint>
        </div>
        <div class="image-comparison">
          <figure>
            <figcaption>
              Исходник
              <div class="photo-tools zoom">
                <button :disabled="zoom<=1" aria-label="Уменьшить" @click="magnify(zoom/1.5)">−</button>
                <button title="Вписать целиком" aria-label="Сбросить масштаб" @click="magnify(1)">{{Math.round(zoom*100)}}%</button>
                <button :disabled="zoom>=12" aria-label="Увеличить" @click="magnify(zoom*1.5)">+</button>
                <ImageHint title="Масштаб">
                  <p>Приближайте колёсиком над нужной точкой. Нажмите на процент, чтобы увидеть всё фото.</p>
                  <p>Перетаскивайте фото мышью. При активном выделении удерживайте среднюю кнопку или пробел.</p>
                  <p>Размер на листе не меняется.</p>
                </ImageHint>
              </div>
            </figcaption>
            <div class="image-stage">
              <svg ref="original" :class="{pan:canPan}"
                :viewBox="view.join(' ')" role="img" aria-label="Фото для выделения"
                @wheel.prevent="wheel" @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="cancel" @lostpointercapture="cancel">
                <image :href="source.preview" :width="source.image.width" :height="source.image.height"/>
                <path v-if="mask" :d="mask" fill="rgba(0,0,0,.53)" fill-rule="evenodd"/>
                <path v-if="tool==='outline'&&points.length" :d="penPath(points)+(closed?'Z':'')" class="selection-line" fill="none"/>
                <circle v-for="([x,y],i) in tool==='outline'&&!closed?points:[]" :key="i" :cx="x" :cy="y" :r="view[2]*.008" :class="{'first-point':!i}" class="outline-point"/>
                <g v-for="f in frames" :key="f.id" :class="[f.kind,{active:active===f.id}]">
                  <rect :x="f.x" :y="f.y" :width="f.width" :height="f.height" vector-effect="non-scaling-stroke"/>
                  <text :x="f.x" :y="f.y>view[1]+view[3]*.065?f.y-view[3]*.012:f.y+view[3]*.052" :font-size="view[3]*.049">{{f.id}}</text>
                </g>
                <rect v-if="draft" v-bind="draft" :class="instrument" vector-effect="non-scaling-stroke"/>
              </svg>
            </div>
            <div class="photo-tools area-tools" role="group" aria-label="Область фото">
              <button v-for="(label,key) in tools" :key="key" :aria-pressed="tool===key" @click="setTool(key)">{{label}}</button>
              <ImageHint title="Область фото">
                  <p><b>Обрезать</b> оставляет прямоугольную часть снимка.</p>
                  <p><b>Обвести объект</b> позволяет задать форму по точкам.</p>
                  <p>При смене режима рамки сохраняются. Печатается только часть внутри выделения.</p>
                </ImageHint>
            </div>
            <div v-if="tool==='outline'&&points.length||region.kind==='crop'" class="photo-tools actions">
              <button v-if="tool==='outline'&&!closed" :disabled="points.length<3" @click="edit({closed:true})">Замкнуть контур</button>
              <button class="danger-btn" @click="tool==='crop'?edit({crop:undefined}):edit({points:[],closed:false})">Сбросить выделение</button>
            </div>
            <div class="photo-tools actions">
              <template v-if="mode!=='silhouette'">
                <button aria-label="Сохранить мелкие подписи" :aria-pressed="instrument==='label'" @click="selectInstrument('label')"><i class="label"/>Подписи</button>
                <button :aria-pressed="instrument==='exclude'" @click="selectInstrument('exclude')"><i class="exclude"/>Не печатать</button>
                <ImageHint title="Рамки">
                  <p><b>Подписи.</b> Обведите буквы зелёной рамкой, чтобы сохранить детали.</p>
                  <p><b>Не печатать.</b> Красная рамка исключает всё внутри неё.</p>
                  <p>Нажмите на номер в списке для увеличения. Крестик удаляет рамку.</p>
                </ImageHint>
              </template>
              <button class="undo" :disabled="!canUndo" aria-label="Отменить выделение" title="Отменить действие · Ctrl+Z" @click="undo">↶ Отменить</button>
            </div>
            <p v-if="instrument==='label'" class="meta">Выделите буквы с небольшим отступом. Для каждой подписи можно добавить рамку.</p>
            <p v-else-if="instrument==='exclude'" class="meta">Протяните красную рамку над тем, что не нужно печатать.</p>
            <p v-else-if="tool==='crop'" class="meta">Протяните рамку вокруг нужной части фото.</p>
            <p v-else-if="tool==='outline'&&!closed" class="meta">Ставьте точки по краю фигуры. Нажмите первую точку, чтобы замкнуть контур.</p>
            <ul v-if="frames.length" class="frames" aria-label="Рамки">
              <li v-for="f in frames" :key="f.id" :class="f.kind">
                <button :aria-pressed="active===f.id&&zoom>1" @click="focus(f)">{{f.kind==='label'?'Подпись':'Скрыто'}} {{f.id}}</button>
                <button :aria-label="(f.kind==='label'?'Удалить подпись ':'Удалить исключение ')+f.id" @click="remove(f.id)">×</button>
              </li>
            </ul>
            <div v-if="labelRegions.length">
              <div class="parameter">
                <label for="label-level">Чёткость подписей</label>
                <ImageHint title="Чёткость подписей">Сдвиньте вправо, чтобы вернуть бледные штрихи во всех зелёных рамках. Если буквы слипаются, сдвиньте влево.</ImageHint>
                <output>{{labelLevel>0?'+':''}}{{labelLevel}}</output>
              </div>
              <input id="label-level" type="range" min="-45" max="45" step="3" v-model.number="labelLevel">
            </div>
          </figure>
          <figure>
            <figcaption>Ход пера
              <label v-if="drawing&&bridges.length" class="check bridge-key"><input type="checkbox" v-model="showBridges">Подсветить перемычки · {{bridges.length}}</label>
            </figcaption>
            <div class="image-stage" :aria-busy="busy">
              <svg v-if="drawing" :viewBox="previewBox" role="img" aria-label="Предпросмотр штрихов" fill="none" stroke="#26343d" stroke-linecap="round" stroke-linejoin="round">
                <path v-for="(line,i) in drawing.strokes" :key="i" :d="penPath(line)" stroke-width="1.25" vector-effect="non-scaling-stroke"/>
                <path v-if="showBridges&&bridges.length" :d="bridges.map(penPath).join('')" stroke="#e34816" stroke-width="2" vector-effect="non-scaling-stroke"/>
              </svg>
              <span v-else>{{busy?'Ищем штрихи…':tool==='outline'&&!closed?'Замкните контур на исходнике':tool==='crop' && region.kind!=='crop'?'Выделите область на исходнике':'Нет результата'}}</span>
            </div>
            <template v-if="mode!=='silhouette'">
              <p v-if="manual" class="meta">Свои настройки · {{names[mode]}}</p>
              <details class="line-options" @input="manual=true">
                <summary>Настроить обводку и маршрут пера</summary>
                <template v-if="mode==='ink'">
                  <div class="parameter">
                    <label for="trace-threshold">Порог яркости</label>
                    <ImageHint title="Порог яркости">Пиксели темнее порога станут штрихами. Увеличьте значение для бледных линий или уменьшите, чтобы убрать серый фон.</ImageHint>
                    <output>{{threshold}}</output>
                  </div>
                  <input id="trace-threshold" type="range" min="0" max="254" v-model.number="threshold">
                </template>
                <template v-else-if="mode==='edges'">
                  <div class="parameter">
                    <label for="trace-details">Детализация</label>
                    <ImageHint title="Детализация">Вправо — больше мелких границ. Влево — только контрастные края.</ImageHint>
                    <output>{{details}}%</output>
                  </div>
                  <input id="trace-details" type="range" min="0" max="100" v-model.number="details">
                </template>
                <div class="parameter">Маршрут пера
                  <ImageHint title="Маршрут пера">
                    <p><b>По расстоянию</b> соединяет концы линий в заданном радиусе.</p>
                    <p><b>Плотные группы</b> ищут близкие штрихи в скоплениях.</p>
                    <p><b>Один контур</b> допускает длинные перемычки.</p>
                    <p>Рамки и обводка могут разделить маршрут.</p>
                  </ImageHint>
                </div>
                <div class="photo-tools routes" role="group" aria-label="Маршрут пера">
                  <button v-for="(label,key) in strategies" :key="key" :aria-pressed="strategy===key" @click="manual=true;strategy=key">{{label}}</button>
                </div>
                <template v-if="strategy==='nearby'">
                  <div class="parameter">
                    <label for="trace-gap">Соединять разрывы</label>
                    <ImageHint title="Соединять разрывы">Максимальная длина новой линии в пикселях исходника в студии. Чем больше значение, тем реже перо поднимается и тем выше риск лишних линий.</ImageHint>
                    <output>{{gap?gap+' пикс.':'Выкл.'}}</output>
                  </div>
                  <input id="trace-gap" type="range" min="0" max="16" step="1" v-model.number="gap">
                </template>
                <div v-else class="experiment">
                  <strong>Экспериментальный режим</strong>
                  <p v-if="strategy==='groups'">В плотных участках могут слипнуться линии. Проверьте перемычки и защитите подписи рамками.</p>
                  <p v-else>Перо может провести линии через пустоты. Пауза возможна только после завершения штриха.</p>
                </div>
              </details>
              <p v-if="strategy!=='nearby'" class="meta">Маршрут «{{strategies[strategy]}}» · проверьте перемычки перед печатью.</p>
              <details class="line-options" @input="manual=true">
                <summary>Настройки линий</summary>
                <div v-if="mode==='ink'" class="option">
                  <label class="check"><input :checked="invert" @change="toggleInvert" type="checkbox">Инвертировать</label>
                  <ImageHint title="Инвертировать">Выберите для светлых линий на тёмном фоне. Порог пересчитается.</ImageHint>
                </div>
                <div v-if="mode==='ink'" class="option">
                  <label class="check"><input v-model="shade" type="checkbox">Штриховать тени</label>
                  <ImageHint title="Штриховать тени">Передаёт полутона частыми линиями. Может увеличить время печати.</ImageHint>
                </div>
                <div class="option">
                  <label class="check"><input v-model="smooth" type="checkbox">Сгладить ступеньки на кривых</label>
                  <ImageHint title="Сгладить ступеньки на кривых">Смягчает мелкие изломы. Выключите, если важны углы.</ImageHint>
                </div>
                <div class="option">
                  <label class="check"><input v-model="clean" type="checkbox">Убирать мелкие точки</label>
                  <ImageHint title="Убирать мелкие точки">Отсекает мелкий шум. Для точек и знаков используйте рамки подписей.</ImageHint>
                </div>
                <div class="option">
                  <label class="check"><input v-model="detail" type="checkbox">Сохранить больше деталей схемы</label>
                  <ImageHint title="Сохранить больше деталей схемы">Сохраняет больше мелких линий в сложных рисунках. Может увеличить время печати.</ImageHint>
                </div>
                <div class="option">
                  <label class="check"><input v-model="fast" type="checkbox">Убрать короткие штрихи</label>
                  <ImageHint title="Убрать короткие штрихи">Убирает часть коротких линий для ускорения печати. Подписи в зелёных рамках защищены.</ImageHint>
                </div>
              </details>
            </template>
            <p v-else class="meta">Перо нарисует только внешний контур по вашим точкам.</p>
          </figure>
        </div>
      </template>
      <div v-if="error" class="output-error" role="alert"><strong>Не удалось подготовить рисунок</strong><p>{{error}}</p><p v-if="source&&!drawing">Попробуйте «Рисунок» на светлом фоне или обрежьте лишние детали.</p></div>
    </div>
    <footer v-if="source">
      <div class="result" role="status">
        <template v-if="drawing">
          <strong :title="printSpeed==='fast'?'Быстрая скорость, исходный размер':'Обычная скорость, исходный размер'"><Icon name="clock"/> {{estimated}}</strong>
          <span>Штрихов: {{drawing.strokes.length}}<template v-if="mode==='ink'&&shade"> · для теней: {{hatchCount}}</template></span>
          <small v-if="joined">Соединено: {{joined}}</small>
          <small v-if="omitted">Пропущено коротких штрихов: {{omitted}}</small>
        </template>
        <span v-else-if="busy">Обработка…</span>
      </div>
      <label v-if="drawing" class="check"><input type="checkbox" v-model="keepOriginal" :disabled="busy">Сохранить оригинал в библиотеке</label>
      <button class="quiet" @click="emit('close')">Отмена</button>
      <button class="primary" :disabled="!drawing||busy" @click="apply">На лист</button>
    </footer>
  </dialog>
</template>

<style scoped>
.photo-dialog {width:min(970px,calc(100% - 24px));padding-block:14px 10px}
.photo-dialog[open]{display:flex;flex-direction:column;overflow:hidden}
.photo-body{min-height:0;overflow:auto;overscroll-behavior:contain;margin-inline:-6px;padding-inline:6px}
.photo-dialog .welcome-head{flex:none}
.photo-dialog .file-row{margin-top:6px}
.original-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;max-height:160px;overflow:auto}
.original-list button{overflow-wrap:anywhere;text-align:left;font-size:.84rem;max-width:100%}

h2{margin-right:auto}
.file-row,.result,.result strong,.photo-tools,.parameter,.option,figcaption,.frames,.frames li{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.file-row .image-file{flex:1;min-width:160px}
.image-file.loaded{display:flex;justify-content:space-between;align-items:center;text-align:left;padding:7px 12px}
.image-file strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.image-file span{flex:none}
.photo-dialog.empty{width:min(450px,calc(100% - 24px));padding-block:18px}
.empty .file-row{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;margin-top:14px}
.empty .image-file{padding:32px 16px;gap:8px}
.empty .image-file strong{white-space:normal;font-size:.95rem}
.empty .clipboard-button{color:var(--muted);font-size:.8rem;justify-self:center;padding:4px 8px}
.empty .clipboard-button:hover{color:var(--accent)}
.file-row .image-file.loaded{min-width:0;border:0;background:transparent;padding:4px 0;gap:12px;font-size:.86rem}
.image-file.loaded strong{font-weight:500}
.image-file.loaded span,.file-row .link-btn{font-size:.82rem;color:var(--muted);white-space:nowrap}
.image-file.loaded:hover span,.file-row .link-btn:hover{color:var(--accent)}
.image-file.loaded:focus-within{outline:2px solid var(--accent)}
.photo-dialog footer .check{font-size:.82rem;color:var(--muted);margin:0 auto 0 0;flex:none}
.photo-tools{gap:6px}
.photo-tools>button:not(.hint){display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:33px;padding:5px 10px;color:var(--muted);font-size:.82rem;font-weight:600;border-radius:9px;border:1px solid var(--line)}
.photo-tools>button:not(.hint):is([aria-pressed=true],:hover:enabled),.frames button:is([aria-pressed=true],:hover){color:var(--accent);background:var(--tint);border-color:var(--accent)}
.photo-tools>.danger-btn:not(.hint){color:var(--danger,#e55c5c)}
.photo-tools.modes{margin-block:12px 16px;padding:4px;background:var(--bg);border-radius:12px;gap:4px}
.photo-tools.modes button:not(.hint){flex-wrap:wrap;gap:3px 8px;padding:9px 12px;border-color:transparent;background:transparent;font-variant-numeric:tabular-nums}
.photo-tools.modes button[aria-description]:not(.hint){flex:1 1 140px;flex-direction:column;align-items:start;text-align:left}
.photo-tools.modes>button:not(.hint):is([aria-pressed=true],:hover:enabled){background:var(--surface);border-color:transparent;box-shadow:0 1px 4px #102b3915}
.photo-tools.modes>button:not(.hint)[aria-pressed=true]{border-color:var(--accent)}
.modes strong{font-size:.94rem;color:var(--text)}
.modes [aria-pressed=true] strong,.modes small{color:var(--accent)}
.modes span{font-weight:500}
.photo-tools.zoom{gap:3px;margin-left:auto}
.photo-tools.zoom button:not(.hint){min-height:28px;padding:3px 8px;font-variant-numeric:tabular-nums}
.zoom .hint{margin-left:5px}
figcaption{min-height:29px;justify-content:space-between}
.photo-dialog .image-comparison{margin:8px 0;gap:18px;align-items:start}
.photo-dialog .image-stage{height:clamp(165px,34vh,390px);padding:4px}
.image-stage svg[aria-label="Фото для выделения"]{cursor:crosshair;touch-action:none}
.image-stage svg.pan[aria-label]{cursor:grab}
.image-stage svg.pan[aria-label]:active{cursor:grabbing}
.label{--mark:#079b6e}
.exclude{--mark:#ea4347}
.area,.selection-line{--mark:#3688f5}
.selection-line,rect{stroke:var(--mark);stroke-width:2;vector-effect:non-scaling-stroke}
rect{fill:var(--mark);fill-opacity:.22}
.active rect{stroke-width:3;fill-opacity:.4}
text{fill:var(--mark);font-weight:bold;stroke:white;stroke-width:3;paint-order:stroke}
i{border-radius:3px;border:2px solid var(--mark);width:12px;height:12px}
.outline-point{fill:#3688f5;stroke:#142437;stroke-width:1;vector-effect:non-scaling-stroke}
.first-point{fill:white}
.area-tools,.actions,.parameter,.meta{margin-top:10px}
.actions .undo{margin-left:auto}
.frames{padding:0;list-style:none;margin:9px 0 0;gap:5px;max-height:110px;overflow:auto}
.frames li{border:1px solid var(--mark);border-radius:8px;gap:0;overflow:hidden}
.frames button{padding:5px 8px;font-size:.8rem;color:var(--text)}
.frames li button+button{color:var(--danger,#eb5656);font-size:1rem;line-height:1}
.frames li button+button:hover{background:#e63a4222}
.parameter{font-size:.88rem;font-weight:600}
.parameter output{margin-left:auto;font-variant-numeric:tabular-nums;color:var(--accent)}
.routes{margin-top:6px}
.experiment{margin-top:9px;border-radius:10px;border:1px solid #d9a022;background:#ffbf001c;padding:9px 12px;font-size:.83rem;line-height:1.4}
.experiment strong{color:light-dark(#795200,#ffda65)}
.experiment p{margin:3px 0 0}
.line-options{margin:12px 0 6px;border-top:1px solid var(--line);padding-top:10px;font-size:.88rem}
.line-options summary{cursor:pointer;font-weight:600}
.option{margin-top:9px;justify-content:space-between;flex-wrap:nowrap}
.option label,.bridge-key{margin:0;font-size:.84rem}
.bridge-key::after{content:'';height:3px;width:16px;background:#e34816;border-radius:3px}
.result{font-size:.85rem;margin-right:auto;color:var(--muted);gap:4px 12px}
.result strong{color:var(--accent);font-size:.95rem;font-variant-numeric:tabular-nums}
.result small{font-size:.8rem}
.photo-dialog footer{flex:none;border-top:1px solid var(--line);margin-top:4px;padding-top:8px}
.photo-dialog footer button{flex:none;white-space:nowrap}
@media(min-width:800px) and (max-height:780px){
  .photo-dialog .image-stage{height:clamp(155px,29vh,225px)}
  .photo-dialog .photo-tools.modes,.parameter,.area-tools,.actions{margin-top:6px}
}
@media(max-width:800px){
  .file-row .image-file{flex-basis:100%}
  .file-row button{font-size:.8rem;padding:6px}
  .photo-dialog:not(.empty) .file-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px}
  .file-row .image-file.loaded{flex-direction:column;align-items:start;gap:2px}
  .image-file.loaded strong{max-width:100%}
  .photo-dialog .photo-tools.modes{margin-block:6px 10px}
  .photo-dialog .image-comparison{grid-template-columns:1fr}
  .photo-dialog .image-comparison figure:last-child{order:-1}
  .photo-dialog .image-comparison figure:last-child figcaption{font-size:.8rem}
  .photo-dialog .bridge-key{font-size:.75rem}
  .photo-dialog footer{flex-wrap:wrap;justify-content:end}
  .photo-dialog footer .check{order:-1;margin:0 auto 0 0;font-size:.82rem}
  .result{order:-2;width:100%;font-size:.8rem;gap:2px 6px}
  .photo-dialog .image-stage{height:clamp(155px,30vh,270px)}
  .photo-dialog .welcome-head{display:flex;gap:6px}
  .welcome-head :deep(.guide){font-size:0;min-width:28px;padding:4px}
  .welcome-head :deep(.guide)::after{content:'?';font-size:1rem}
  .photo-tools.modes button:not(.hint){padding:4px 8px;min-height:26px}
  .photo-tools.modes button[aria-description]:not(.hint){flex-basis:44%;align-self:stretch;justify-content:start;font-size:.75rem;text-align:left;padding-inline:6px}
  .photo-tools.modes span{text-wrap:balance}
  .photo-tools.modes strong{font-size:.86rem}
  .photo-tools .undo:not(.hint){margin-left:0}
  .result small{display:none}
  .photo-dialog footer .check{white-space:normal;max-width:100%}
}
</style>
