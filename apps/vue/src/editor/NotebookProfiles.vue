<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import type {LetterDocument,Records} from '../data/model'
import {applyPaper,selectedNotebook,snapshotPaper} from '../data/notebook-paper'
const props=defineProps<{doc:LetterDocument;user:Records['user']}>()
const emit=defineEmits<{new:[];change:[]}>()
const allProfiles=computed(()=>props.user.notebooks??[])
const profiles=computed(()=>allProfiles.value.filter(profile=>(profile.paper.notebookLayout==='upright')===(props.doc.notebookLayout==='upright')))
const active=computed(()=>selectedNotebook(props.doc,profiles.value))
const name=ref(''),notice=ref(''),saving=ref(false),nameField=ref<HTMLInputElement>()
const existing=computed(()=>profiles.value.find(p=>p.name===name.value.trim()))
function choose(event:Event) {
  const selected=profiles.value.find(p=>p.id===(event.target as HTMLSelectElement).value)
  if(selected)applyPaper(props.doc,selected.paper,selected.id)
  else delete props.doc.notebookProfileId
  notice.value='';name.value='';saving.value=false
  if(selected)emit('change')
}
function manualNotebook() {
  emit('new')
  notice.value='';saving.value=false
}
async function startSave(){
  saving.value=true;name.value='';notice.value=''
  await nextTick()
  nameField.value?.focus()
}
function save() {
  const title=name.value.trim()
  if(!title)return
  const id=existing.value?.id??crypto.randomUUID(),entry={id,name:title,paper:snapshotPaper(props.doc)}
  props.user.notebooks=existing.value?allProfiles.value.map(p=>p.id===id?entry:p):[...allProfiles.value,entry]
  props.doc.notebookProfileId=id
  saving.value=false;notice.value='Замеры сохранены.'
}
</script>
<template><section class="notebook-library" aria-label="Тетрадь и замеры">
  <div v-if="profiles.length" class="notebook-pick">
    <label class="field">Мои тетради<select :value="active?.id??''" @change="choose">
      <option value="">Свои замеры</option><option v-for="p in profiles" :key="p.id" :value="p.id">{{p.name}}</option>
    </select></label>
    <button class="link-btn" @click="manualNotebook">Новая тетрадь</button>
  </div>
  <slot/>
  <div v-if="!active" class="save-notebook">
    <button v-if="!saving" class="quiet" @click="startSave">Сохранить тетрадь…</button>
    <form v-else @submit.prevent="save">
      <label class="field">Название тетради<input ref="nameField" v-model="name" placeholder="Например, алгебра" required></label>
      <div class="inline"><button type="submit" class="quiet" :disabled="!name.trim()">{{existing?'Обновить замеры «'+existing.name+'»':'Сохранить тетрадь'}}</button>
        <button type="button" class="link-btn" @click="saving=false">Отмена</button></div>
    </form>
  </div>
  <p v-if="notice" role="status" class="meta">{{notice}}</p>
</section></template>
