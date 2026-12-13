<script setup lang="ts">
import {ref} from 'vue'
import {useStudio} from '../data/store'
import {documentFile,readDocumentFile} from '../data/document-file'
import {basename,saveBlob} from '../rendering/exports'
import {typeset} from '../rendering/pages'
import type {Records} from '../data/model'
const store=useStudio(), dialog=ref<HTMLDialogElement>(),input=ref<HTMLInputElement>()
const pending=ref<Records>(),notice=ref(''),busy=ref(false)
defineProps<{importOnly?:boolean;disabled?:boolean}>()
const emit=defineEmits<{opened:[]}>()
function show(){pending.value=undefined;notice.value='';dialog.value?.showModal()}
async function save(){
  busy.value=true
  try{if(await saveBlob(documentFile(store.state),basename(store.state.document)+'.plottery-doc.json'))notice.value='Документ сохранён.'}
  catch(e){notice.value=String(e)}
  finally{busy.value=false}
}
async function choose(event:Event){
  const el=event.target as HTMLInputElement,file=el.files?.[0]
  el.value='';pending.value=undefined;notice.value=''
  if(!file)return
  try{
    const records=readDocumentFile(await file.text())
    const forms=window.PocherkStrokes.compile(records.handwriting.notebook.letters)
    for(const char of records.handwriting.libraryOnly??[])delete forms[char]
    typeset(records.document,{...records.handwriting.hand,personalForms:forms})
    pending.value=records
  }catch(e){notice.value=String(e)}
}
async function open(){
  if(!pending.value||busy.value)return
  busy.value=true
  try{await store.openDocument(pending.value);dialog.value?.close();emit('opened')}
  catch(e){notice.value=String(e)}
  finally{busy.value=false}
}
</script>
<template>
  <button :class="importOnly?'quiet':'link-btn'" :disabled="!store.ready||disabled" @click="show">{{importOnly?'Импортировать':'Файл'}}</button>
  <dialog ref="dialog" class="image-dialog" aria-label="Файлы Plottery">
    <header class="welcome-head"><h2>Файлы Plottery</h2><button class="dismiss" :disabled="busy" @click="dialog?.close()" aria-label="Закрыть">×</button></header>
    <p>Файл .plottery-doc.json хранит текст, почерк и настройки бумаги для дальнейшего редактирования.</p>
    <div class="inline"><button v-if="!importOnly" class="quiet" :disabled="busy" @click="save">Скачать копию</button><button class="quiet" :disabled="busy" @click="input?.click()">Импортировать файл…</button></div>
    <p v-if="!importOnly" class="meta">Для PDF, PNG и SVG выберите «Экспорт» в редакторе.</p>
    <input ref="input" type="file" accept=".json" hidden @change="choose">
    <template v-if="pending"><p>Импорт добавит отдельный документ в «Мои документы».</p><button class="primary" :disabled="busy" @click="open">Импортировать «{{pending.document.title||'Без названия'}}»</button></template>
    <p v-if="notice" role="status">{{notice}}</p>
  </dialog>
</template>
