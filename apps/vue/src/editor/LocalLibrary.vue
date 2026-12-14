<script setup lang="ts">
import {ref,shallowRef} from 'vue'
import {offlineStatus} from '../offline'
import {originals,type Original} from '../data/originals'
import {saveBlob} from '../rendering/exports'

const images=shallowRef<Original[]>([])
const usage=ref(''),notice=ref(''),persistent=ref(false)
const size=(n:number)=>(n/1048576).toLocaleString('ru',{maximumFractionDigits:1})+' МБ'
async function inspect(event:Event){
  if(!(event.target as HTMLDetailsElement).open)return
  try{
    images.value=await originals()
    const {usage:used,quota}=await navigator.storage.estimate()
    if(used!==undefined&&quota)usage.value='Сайт занимает около '+size(used)+' из '+size(quota)+' с учётом кэша.'
    persistent.value=await navigator.storage.persisted()
  }catch{notice.value='Браузер не предоставил сведения о хранилище.'}
}
async function persist(){
  try{persistent.value=await navigator.storage.persist()}catch{persistent.value=false}
  notice.value=persistent.value?'':'Браузер не разрешил постоянное хранение. Сохраните резервную копию.'
}
async function download(image:Original){
  try{await saveBlob(image.blob,image.name)}catch(e){notice.value=String(e)}
}
</script>
<template>
  <details class="local-library" @toggle="inspect">
    <summary>Хранилище и перенос</summary>
    <p v-if="offlineStatus" role="status">{{offlineStatus}}</p>
    <p class="meta">{{usage}} Очистка данных сайта удалит локальные работы.</p>
    <p v-if="persistent" class="meta">Постоянное хранение разрешено.</p>
    <button v-else class="quiet" @click="persist">Запросить постоянное хранение</button>
    <details v-if="images.length">
      <summary>Оригиналы изображений · {{images.length}}</summary>
      <button v-for="image in images" :key="image.id" class="quiet" @click="download(image)">Скачать {{image.name}} · {{size(image.blob.size)}}</button>
    </details>
    <p v-if="notice" role="status">{{notice}}</p>
  </details>
</template>
<style scoped>
.local-library{padding:.8rem 0;overflow-wrap:anywhere}
summary{cursor:pointer;font-weight:550}
details[open]>summary{margin-bottom:.6rem}
button{max-width:100%;white-space:normal;margin:.3rem .5rem .3rem 0}
</style>
