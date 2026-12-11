<script setup lang="ts">
import {ref} from 'vue'
import {useStudio} from '../data/store'
import {documentFile,readDocumentFile} from '../data/document-file'
import {basename,saveBlob} from '../rendering/exports'
import {typeset} from '../rendering/pages'
import type {Records} from '../data/model'
const store=useStudio(), dialog=ref<HTMLDialogElement>(),input=ref<HTMLInputElement>()
const pending=ref<Records>(),notice=ref(''),busy=ref(false)
const pendingNew=ref(false)
const emit=defineEmits<{opened:[];created:[]}>()
function show(){pending.value=undefined;pendingNew.value=false;notice.value='';dialog.value?.showModal()}
async function save(){
  busy.value=true
  try{if(await saveBlob(documentFile(store.state),basename(store.state.document)+'.plottery-doc.json'))notice.value='Документ сохранён.'}
  catch(e){notice.value=String(e)}
  finally{busy.value=false}
}
async function choose(event:Event){
  const el=event.target as HTMLInputElement,file=el.files?.[0]
  el.value='';pending.value=undefined;pendingNew.value=false;notice.value=''
  if(!file)return
  try{
    const records=readDocumentFile(await file.text())
    const forms=window.PocherkStrokes.compile(records.handwriting.notebook.letters)
    for(const char of records.handwriting.libraryOnly??[])delete forms[char]
    typeset(records.document,{...records.handwriting.hand,personalForms:forms})
    pending.value=records
  }catch(e){notice.value=String(e)}
}
function open(){
  if(!pending.value)return
  try{store.openDocument(pending.value);emit('opened');dialog.value?.close()}
  catch(e){notice.value=String(e)}
}
function create(){
  try{store.newDocument();emit('created');dialog.value?.close()}
  catch(e){notice.value=String(e)}
}
</script>
<template>
  <button class="quiet" :disabled="!store.ready" @click="show">Документ</button>
  <dialog ref="dialog" class="image-dialog" aria-label="Документ Plottery">
    <header class="welcome-head"><h2>Документ Plottery</h2><button class="dismiss" @click="dialog?.close()" aria-label="Закрыть">×</button></header>
    <p>Файл переносит текст, вставки, почерк и профили тетрадей между браузерной студией и настольным приложением.</p>
    <div class="inline"><button class="quiet" @click="pending=undefined;pendingNew=true">Новый документ…</button>
      <button class="quiet" :disabled="busy" @click="save">Сохранить документ</button><button class="quiet" @click="input?.click()">Открыть документ…</button></div>
    <input ref="input" type="file" accept=".json" hidden @change="choose">
    <template v-if="pending"><p>Открыть «{{pending.document.title}}» вместо текущего документа? Можно сначала сохранить текущую работу в файл.</p><button class="primary" @click="open">Открыть «{{pending.document.title}}»</button></template>
    <template v-else-if="pendingNew"><p>Создать пустой документ вместо текущего? Текущую работу можно сначала сохранить в файл.</p><button class="primary" @click="create">Создать документ</button></template>
    <p v-if="notice" role="status">{{notice}}</p>
  </dialog>
</template>
