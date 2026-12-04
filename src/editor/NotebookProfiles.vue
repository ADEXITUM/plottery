<script setup lang="ts">
import {computed,ref} from 'vue'
import type {LetterDocument,Records} from '../data/model'
import {applyPaper,defaultGrid,selectedNotebook,snapshotPaper} from '../data/notebook-paper'
const props=defineProps<{doc:LetterDocument;user:Records['user']}>()
const profiles=computed(()=>props.user.notebooks??[])
const active=computed(()=>selectedNotebook(props.doc,profiles.value))
const name=ref(''),notice=ref(''),saving=ref(false)
const existing=computed(()=>profiles.value.find(p=>p.name===name.value.trim()))
function choose(event:Event) {
  const selected=profiles.value.find(p=>p.id===(event.target as HTMLSelectElement).value)
  if(selected)applyPaper(props.doc,selected.paper,selected.id)
  else delete props.doc.notebookProfileId
  notice.value='';name.value='';saving.value=false
}
function manualNotebook() {
  applyPaper(props.doc,{orientation:'portrait',ruling:'grid',notebookSize:{w:148,h:208.5},cellGrid:defaultGrid})
  notice.value='';saving.value=false
}
function save() {
  const title=name.value.trim()
  if(!title)return
  const id=existing.value?.id??crypto.randomUUID(),entry={id,name:title,paper:snapshotPaper(props.doc)}
  props.user.notebooks=existing.value?profiles.value.map(p=>p.id===id?entry:p):[...profiles.value,entry]
  props.doc.notebookProfileId=id
  saving.value=false;notice.value='Замеры сохранены.'
}
</script>
<template><section class="notebook-library">
  <label class="field">Мои тетради<select aria-label="Мои тетради" :value="active?.id??''" @change="choose">
    <option value="">Не выбрано</option><option v-for="p in profiles" :key="p.id" :value="p.id">{{p.name}}</option>
  </select></label>
  <p v-if="active" class="meta">Замеры взяты из профиля. Чтобы ввести свои, выберите «Не выбрано».</p>
  <template v-else-if="doc.format==='notebook'">
    <p class="meta">Эти замеры хранятся в документе. Их можно сохранить для других работ.</p>
    <button v-if="!saving" class="link-btn" @click="saving=true;name='';notice=''">Сохранить в мои тетради…</button>
    <template v-else><label class="field">Название тетради<input v-model="name" placeholder="Например, алгебра"></label>
      <div class="inline"><button class="quiet" :disabled="!name.trim()" @click="save">{{existing?'Обновить замеры «'+existing.name+'»':'Сохранить тетрадь'}}</button>
        <button class="link-btn" @click="saving=false">Отмена</button></div>
    </template>
  </template>
  <button v-else class="link-btn" @click="manualNotebook">Ввести замеры тетради</button>
  <p v-if="notice" role="status" class="meta">{{notice}}</p>
</section></template>
