<script setup lang="ts">
import {ref,shallowRef,watch,watchEffect,onMounted,onBeforeUnmount} from 'vue'
import {initialThreshold,type TracePreview} from './trace'
import {readDrawing} from './decode'
import {penPath} from '../../rendering/sketch'
import type {PenPoint,TracedDrawing} from '../../data/model'

const emit=defineEmits<{apply:[drawing:TracedDrawing];close:[]}>()
const dialog=ref<HTMLDialogElement>(),original=ref<HTMLElement>()
const source=shallowRef<Awaited<ReturnType<typeof readDrawing>>>(),drawing=shallowRef<TracedDrawing>()
const offset=ref<PenPoint>([0,0])
const shade=ref(false),hatchCount=ref(0)
const filename=ref(''),threshold=ref(160),clean=ref(true),busy=ref(false),error=ref(''),dragging=ref(false)
let version=0
onMounted(()=>dialog.value!.showModal())
onBeforeUnmount(()=>{version++})

async function openFile(file?:File) {
  if(!file) return
  const current=++version
  source.value=undefined;drawing.value=undefined;error.value='';busy.value=true;filename.value=file.name
  try {
    const decoded=await readDrawing(file)
    if(current!==version) return
    threshold.value=initialThreshold(decoded.image.gray);source.value=decoded
  } catch(e) {
    if(current===version) {error.value=e instanceof Error?e.message:'Не удалось открыть файл.';busy.value=false}
  }
}
function choose(e:Event) {
  const el=e.target as HTMLInputElement
  openFile(el.files?.[0]);el.value=''
}
function drop(e:DragEvent){dragging.value=false;openFile(e.dataTransfer?.files[0])}
watchEffect(()=>{if(original.value&&source.value) original.value.replaceChildren(source.value.canvas)},{flush:'post'})
watch([source,threshold,clean,shade],([decoded,level,filter,withShadows],_,onCleanup)=>{
  if(!decoded) return
  const current=version
  busy.value=true;error.value='';drawing.value=undefined
  let worker:Worker|undefined,active=true
  function fail(message:string){if(active&&current===version){error.value=message;busy.value=false}}
  const timer=setTimeout(()=>{
    try {
      worker=new Worker(new URL('./trace.worker.ts',import.meta.url),{type:'module'})
      worker.onmessage=(event:MessageEvent<TracePreview|{error:string}>)=>{
        if(active&&current===version) {
          if('error' in event.data) error.value=event.data.error
          else {drawing.value=event.data.drawing;offset.value=event.data.offset;hatchCount.value=event.data.hatchCount}
          busy.value=false
        }
        worker?.terminate()
      }
      worker.onerror=()=>{fail('Обработка прервалась. Попробуйте снова выбрать файл.');worker?.terminate()}
      worker.postMessage({image:decoded.image,options:{threshold:level,clean:filter,shade:withShadows}})
    } catch {fail('Не удалось запустить обработку изображения.');worker?.terminate()}
  },100)
  onCleanup(()=>{active=false;clearTimeout(timer);worker?.terminate()})
})
</script>
<template><dialog ref="dialog" class="image-dialog" aria-labelledby="image-title" @cancel.prevent="emit('close')">
  <header class="welcome-head"><h2 id="image-title">Рисунок из файла</h2><button class="dismiss" aria-label="Закрыть импорт" @click="emit('close')">×</button></header>
  <p>Выберите схему или рисунок тёмными линиями на светлом фоне. Цветные линии тоже превратятся в штрихи одного пера.</p>
  <label class="image-file" :class="{over:dragging}" @dragover.prevent="dragging=true" @dragleave="dragging=false" @drop.prevent="drop">
    <input type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" aria-label="Выбрать файл рисунка" @change="choose">
    <strong>{{filename||'Выбрать или перетащить файл'}}</strong><span>{{filename?'Заменить файл · ':''}}PNG, JPEG · до 12 МБ</span>
  </label>
  <template v-if="source">
    <div class="image-comparison">
      <figure><figcaption>Исходник</figcaption><div class="image-stage" ref="original"></div></figure>
      <figure><figcaption>Ход пера</figcaption><div class="image-stage" :aria-busy="busy">
        <svg v-if="drawing" :viewBox="'0 0 '+source.image.width+' '+source.image.height" role="img" aria-label="Предпросмотр штрихов" fill="none" stroke="#26343d" stroke-linecap="round" stroke-linejoin="round" :stroke-width="Math.max(1,Math.max(source.image.width,source.image.height)/250)">
          <g :transform="'translate('+offset.join(' ')+')'"><path v-for="(line,i) in drawing.strokes" :key="i" :d="penPath(line)"/></g>
        </svg><span v-else>{{busy?'Ищем штрихи…':'Нет результата'}}</span>
      </div></figure>
    </div>
    <label class="range-label" for="trace-threshold">Порог яркости <output>{{threshold}}</output></label>
    <input id="trace-threshold" type="range" min="0" max="254" v-model.number="threshold">
    <div class="range-ends"><span>Только тёмные линии</span><span>Включить светлые</span></div>
    <label class="check"><input v-model="clean" type="checkbox">Убирать мелкие точки</label>
    <label class="check"><input id="trace-shading" v-model="shade" type="checkbox">Штриховать тени</label>
  </template>
  <p v-if="error" class="warning" role="alert">{{error}}</p>
  <footer><span class="meta" role="status">{{drawing?'Штрихов: '+drawing.strokes.length+(shade?' · для теней: '+hatchCount:''):busy?'Обработка…':''}}</span>
    <button class="quiet" @click="emit('close')">Отмена</button><button class="primary" :disabled="!drawing||busy" @click="drawing&&emit('apply',drawing)">На лист</button></footer>
</dialog></template>
