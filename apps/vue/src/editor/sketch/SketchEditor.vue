<script setup lang="ts">
import {ref,shallowRef,onMounted,onBeforeUnmount,toRaw} from 'vue'
import type {SketchContent,Drawing} from '../../data/model'
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types'
const props=defineProps<{drawing?:Drawing}>()
const emit=defineEmits<{apply:[value:SketchContent];close:[]}>()
const modal=ref<HTMLDialogElement>(),host=ref<HTMLElement>(),api=shallowRef<ExcalidrawImperativeAPI>()
const error=ref(''),busy=ref(false)
let unmount:(()=>void)|undefined, convert:typeof import('./convert').convertSketch, alive=true
onMounted(async()=>{
  modal.value!.showModal()
  Object.assign(window,{EXCALIDRAW_ASSET_PATH:new URL(import.meta.env.DEV?'/node_modules/@excalidraw/excalidraw/dist/prod/':'./excalidraw/',document.baseURI).href})
  try {
    const sdk=await import('./mount')
    if(!alive) return
    convert=sdk.convertSketch
    unmount=sdk.mountSketch(host.value!,structuredClone(toRaw(props.drawing)),document.documentElement.dataset.theme==='tide',value=>{api.value=value})
  } catch { if(alive) error.value='Не удалось загрузить редактор рисунка. Закройте окно и откройте его снова.' }
})
onBeforeUnmount(()=>{alive=false;unmount?.()})
async function apply() {
  if(!api.value || busy.value) return
  busy.value=true;error.value=''
  try {const drawing=await convert(api.value.getSceneElements());if(alive) emit('apply',drawing)}
  catch(e){error.value=e instanceof Error?e.message:'Не удалось подготовить штрихи.'}
  finally {busy.value=false}
}
</script>
<template><dialog ref="modal" class="sketch-dialog" aria-labelledby="sketch-title" @cancel.prevent="emit('close')">
  <header><h2 id="sketch-title">Рисунок · Excalidraw</h2><button class="quiet" @click="emit('close')">Отмена</button><button class="primary" :disabled="busy||!api" @click="apply">{{busy?'Готовим штрихи…':'На лист'}}</button></header>
  <p class="meta">На листе рисунок выполняется одними чернилами. Заливки переходят в штриховку, подписи — в ваш почерк.</p>
  <p v-if="error" class="warning" role="alert">{{error}}</p>
  <span v-if="!api&&!error" class="meta">Открываем холст…</span><div ref="host" class="sketch-host"></div>
</dialog></template>
