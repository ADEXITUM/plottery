<script setup lang="ts">
import {computed,ref} from 'vue'
import {lecturePrompt,parseLecture,type Lecture} from './lecture'

const emit=defineEmits<{insert:[content:Lecture]}>()
const modal=ref<HTMLDialogElement>(),promptField=ref<HTMLTextAreaElement>()
const examples=ref<HTMLDetailsElement>()
const source=ref(''),notice=ref(''),instructions=lecturePrompt()
const result=computed(()=>{
  try{return {lecture:parseLecture(source.value)}}
  catch(error){return {error:(error as Error).message}}
})
function open(text=''){
  source.value=text;notice.value=''
  modal.value?.showModal()
}
function insert(lecture?:Lecture){
  if(!lecture)return
  modal.value?.close()
  emit('insert',lecture)
}
async function copy(){
  try{await navigator.clipboard.writeText(instructions);notice.value='Скопировано. Добавьте тему в сообщении для ИИ.'}
  catch{if(examples.value)examples.value.open=true;promptField.value?.focus();promptField.value?.select();notice.value='Выделенный текст можно скопировать вручную.'}
}
defineExpose({open})
</script>
<template>
  <button class="glyph-action" @mousedown.prevent @click="open()">Лекция из ИИ</button>
  <dialog class="image-dialog lecture" ref="modal" aria-labelledby="lecture-title">
    <header class="welcome-head"><h2 id="lecture-title">Лекция из ИИ</h2><button class="dismiss" aria-label="Закрыть лекцию" @click="modal?.close()">×</button></header>
    <p>Скопируйте инструкцию в чат с ИИ и добавьте тему. Ответ вставьте сюда или прямо на лист. Студия обработает его локально.</p>
    <button class="quiet" @click="copy">Скопировать промпт</button>
    <p v-if="notice" role="status">{{notice}}</p>
    <details ref="examples"><summary>Формат и примеры</summary><textarea ref="promptField" aria-label="Промпт" readonly :value="instructions" rows="7"/></details>
    <label class="field">Текст лекции<textarea v-model="source" rows="7" placeholder="Заголовки, списки, схемы Mermaid, дроби и графики…"/></label>
    <div v-if="result.error" class="output-error" role="alert">{{result.error}}</div>
    <p v-else-if="source" class="meta">Символов {{result.lecture?.text.length}} · Вставок {{result.lecture?.blocks.length}}. Изменить их можно во вкладке «Вставки».</p>
    <div class="inline">
      <button class="primary" :disabled="!source.trim()||!!result.error" @click="insert(result.lecture)">Вставить лекцию</button>
      <button class="link-btn" :disabled="!source" @click="insert({text:source,blocks:[]})">Как обычный текст</button>
    </div>
  </dialog>
</template>
<style scoped>
.lecture{width:min(570px,94vw)}
.lecture textarea{display:block;width:100%;resize:vertical;padding:10px;font-size:.91rem;margin:6px 0}
.lecture details{margin:10px 0;color:var(--muted);font-size:.87rem}
.lecture summary{cursor:pointer}
.lecture .inline{margin-top:16px}
</style>
