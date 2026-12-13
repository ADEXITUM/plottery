<script setup lang="ts">
import {computed,ref} from 'vue'
import type {BedProfile,LetterDocument} from '../data/model'
import {notebookSide,type PageSide} from '../data/notebook-paper'
import {placeSpread} from '../plotter/notebook-layout'
import {defaultBed} from '../plotter/bed'
const props=defineProps<{doc:LetterDocument;bed?:BedProfile}>()
const emit=defineEmits<{change:[]}>()
const side=computed(()=>notebookSide(props.doc,0)),error=ref('')
function select(first:PageSide) {
  const doc=props.doc
  if(doc.notebookLayout!=='upright'&&doc.orientation==='portrait'&&doc.bedPlacement&&!doc.spread &&
    !placeSpread(doc,props.bed??defaultBed,first==='left'?'lower':'upper')){
    error.value='Проверьте размеры разворота и укладку на столе.';return
  }
  doc.firstPageSide=first
  error.value=''
  emit('change')
}
</script>
<template><fieldset class="paper-start"><legend>Начать писать</legend>
  <div class="section-switch" role="group" aria-label="Первая страница тетради">
    <button :aria-pressed="side==='left'" @click="select('left')">С левой страницы</button>
    <button :aria-pressed="side==='right'" @click="select('right')">С правой страницы</button>
  </div>
  <p v-if="error" class="warning" role="alert">{{error}}</p>
  <p v-else class="meta">Дальше страницы чередуются. Красное поле остаётся у наружного края.</p>
</fieldset></template>
