<script setup lang="ts">
import {ref,shallowRef} from 'vue'
import {useStudio,snapshot} from '../data/store'
import {libraryFile,previewLibrary} from '../data/library-file'
import {plotter} from '../plotter/controller'
import {offlineStatus,checking,checkForUpdate,updateMessage,updateReady} from '../offline'
import {originals,type Original} from '../data/originals'
import {saveBlob} from '../rendering/exports'

const store=useStudio(),busy=ref(false),profile=ref(false)
const dialog=ref<HTMLDialogElement>(),input=ref<HTMLInputElement>()
const preview=shallowRef<Awaited<ReturnType<typeof previewLibrary>>>()
const restoreError=ref('')
async function save(){
  busy.value=true;notice.value=''
  try{
    await store.syncDocument()
    const file=await libraryFile(snapshot(store.state))
    if(await saveBlob(file,'Plottery-'+new Date().toISOString().slice(0,10)+'.plottery-library'))
      notice.value='Архив подготовлен. Проверьте его через «Проверить архив».'
  }catch(e){notice.value='Не удалось собрать библиотеку. '+String(e)}
  finally{busy.value=false}
}
async function choose(){
  const file=input.value?.files?.[0]
  if(!file)return
  input.value!.value=''
  busy.value=true;notice.value='';restoreError.value=''
  try{
    await store.syncDocument()
    preview.value=await previewLibrary(file,snapshot(store.state))
    profile.value=false
    dialog.value?.showModal()
  }catch(e){notice.value=String(e)}
  finally{busy.value=false}
}
async function restore(){
  if(!preview.value||busy.value||plotter.value?.port||plotter.value?.busy)return
  busy.value=true
  try{
    await preview.value.install(profile.value)
    location.reload()
  }catch{
    restoreError.value='Импорт отменён. Проверьте свободное место и повторите проверку архива. Текущие работы сохранены.'
    busy.value=false
  }
}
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
    <button v-if="offlineStatus&&!updateReady" type="button" class="quiet" :disabled="checking" @click="checkForUpdate(true)">{{checking?'Проверяем…':'Проверить обновления'}}</button>
    <p v-if="updateMessage&&!updateReady" role="status">{{updateMessage}}</p>
    <p class="meta">{{usage}} Очистка данных сайта удалит локальные работы.</p>
    <p v-if="persistent" class="meta">Постоянное хранение разрешено.</p>
    <button v-else class="quiet" @click="persist">Запросить постоянное хранение</button>
    <p>Архив включает документы, почерки, историю и оригиналы. Храните его вне папки приложения. Файл содержит личные данные.</p>
    <div class="archive-actions">
    <button class="quiet" :disabled="busy||!store.ready||!!plotter?.busy" @click="save">Скачать библиотеку</button>
    <button class="quiet" :disabled="busy||!store.ready" @click="input?.click()">Проверить архив</button>
    </div>
    <input ref="input" type="file" accept=".plottery-library" hidden @change="choose">
    <dialog ref="dialog" class="image-dialog" aria-label="Проверка библиотеки" @cancel="busy&&$event.preventDefault()">
      <template v-if="preview">
        <h2>Проверка библиотеки</h2>
        <p>Будет добавлено документов — {{preview.documents}}, почерков — {{preview.hands}}, записей печати — {{preview.prints}}, оригиналов — {{preview.images}}.</p>
        <p>Конфликтов — {{preview.conflicts}}. Различающиеся записи с одинаковыми номерами получат новые номера. Совпадающие пропускаются.</p>
        <p>После подтверждения студия перезагрузится и откроет «{{preview.title}}». Текущая работа останется в документах. Положение плоттера не переносится.</p>
        <label><input type="checkbox" v-model="profile"> Применить имя, тему и настройки стола из архива</label>
        <p v-if="plotter?.port||plotter?.busy">Для переноса завершите сеанс и отключите плоттер или симулятор.</p>
        <p v-if="restoreError" role="alert">{{restoreError}}</p>
        <button class="quiet" :disabled="busy" @click="dialog?.close()">Отмена</button>
        <button class="primary" :disabled="busy||!!plotter?.port||!!plotter?.busy" @click="restore">Восстановить библиотеку</button>
      </template>
    </dialog>
    <details v-if="images.length">
      <summary>Оригиналы изображений · {{images.length}}</summary>
      <button v-for="image in images" :key="image.id" class="quiet" @click="download(image)">Скачать {{image.name}} · {{size(image.blob.size)}}</button>
    </details>
    <p v-if="notice" role="status">{{notice}}</p>
  </details>
</template>
<style scoped>
.local-library{padding:.8rem 0;overflow-wrap:anywhere}
.archive-actions{display:flex;gap:.5rem;flex-wrap:wrap}
.local-library dialog[open]{display:grid;gap:.8rem;max-height:90dvh;overflow:auto}
summary{cursor:pointer;font-weight:550}
details[open]>summary{margin-bottom:.6rem}
button{max-width:100%;white-space:normal;margin:.3rem .5rem .3rem 0}
</style>
