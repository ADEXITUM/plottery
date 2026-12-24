<script setup lang="ts">
import type {LetterDocument,Ruling} from '../data/model'
import {rulingStep} from '../data/notebook-paper'
import {rulingNames} from './paper-labels'

defineProps<{doc:LetterDocument}>()
const emit=defineEmits<{orientation:[event:Event];ruling:[value:Ruling];pitch:[event:Event]}>()
</script>

<template>
  <label v-if="doc.format!=='notebook'||doc.notebookLayout!=='upright'" class="field">
    {{doc.format==='notebook'?'Ориентация страницы':'Ориентация'}}
    <select :value="doc.orientation" @change="emit('orientation',$event)">
      <option value="portrait">Книжная</option>
      <option value="landscape">Альбомная</option>
    </select>
  </label>
  <fieldset>
    <legend>Разлиновка</legend>
    <div class="ruling-options">
      <button v-for="(name,key) in rulingNames" :key="key" :aria-pressed="doc.ruling===key" @click="doc.ruling!==key&&emit('ruling',key)">
        <span class="sample" :data-ruling="key" aria-hidden="true"/>
        <strong>{{name}}</strong>
      </button>
    </div>
  </fieldset>
  <label v-if="doc.ruling==='ruled'" class="field">Расстояние между линиями, мм
    <input type="number" min="3" max="20" step=".1" :value="rulingStep(doc)" @change="emit('pitch',$event)">
  </label>
</template>

<style scoped>
.ruling-options strong {overflow-wrap:normal}
.sample {
  flex:0 1 28px;min-width:18px;height:32px;border:1px solid var(--line);border-radius:3px;
  background-color:white;background-position:center;
  --lines:linear-gradient(#92b2e2 1px,transparent 1px);
}
[data-ruling=grid] {background-image:var(--lines),linear-gradient(90deg,#92b2e2 1px,transparent 1px);background-size:6px 6px}
[data-ruling=ruled] {background-image:var(--lines);background-size:100% 8px}
[data-ruling=narrow] {background-image:var(--lines);background-size:100% 6px}
[data-ruling=dots] {background-image:radial-gradient(circle,#5579af 1px,transparent 1.2px);background-size:6px 6px}
</style>
