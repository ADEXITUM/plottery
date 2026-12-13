<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import type {LetterDocument,NotebookProfile} from '../data/model'
import {printOffset,type PageSide} from '../data/notebook-paper'

const props=defineProps<{doc:LetterDocument;side:PageSide;profile?:NotebookProfile;expanded?:boolean}>()
const offset=computed(()=>printOffset(props.doc,props.side))
const right=ref<number|string>(0),up=ref<number|string>(0),saved=ref(false)
watch([offset,()=>props.side,()=>props.profile],()=>{
  right.value=offset.value.x;up.value=-offset.value.y;saved.value=false
},{immediate:true,flush:'sync'})
const valid=computed(()=>typeof right.value==='number'&&Number.isFinite(right.value)&&typeof up.value==='number'&&Number.isFinite(up.value))
const changed=computed(()=>right.value!==offset.value.x||up.value!==-offset.value.y)
function save() {
  if(!valid.value)return
  const point={x:Number(right.value),y:-Number(up.value)}
  const side=props.side,profile=props.profile
  props.doc.printOffsets={...props.doc.printOffsets,[side]:point}
  if(profile)profile.paper.printOffsets={...profile.paper.printOffsets,[side]:{...point}}
  saved.value=true
}
</script>
<template>
  <details class="paper-section" :open="expanded"><summary>Поправка печати</summary>
    <form class="paper-section-body" @submit.prevent="save">
      <p>{{side==='left'?'Левая':'Правая'}} страница{{profile?' · '+profile.name:''}}. Смотрите как при чтении. Влево и вниз — со знаком минус.</p>
      <div class="dimension-pair">
        <label class="field">Вправо по странице, мм<input v-model.number="right" type="number" step=".1" required @input="saved=false"></label>
        <label class="field">Вверх по странице, мм<input v-model.number="up" type="number" step=".1" required @input="saved=false"></label>
      </div>
      <p v-if="profile" class="meta">Сохранение изменит поправку этой стороны в документе и профиле «{{profile.name}}».</p>
      <div class="inline">
        <button v-if="right||up" type="button" class="link-btn" @click="right=up=0;saved=false">Обнулить значения</button>
        <button type="submit" class="quiet" :disabled="!valid||!changed">Сохранить поправку</button>
      </div>
      <p v-if="saved" class="meta" role="status">{{profile?'Поправка сохранена в документе и профиле тетради.':'Поправка сохранена в документе.'}}</p>
    </form>
  </details>
</template>
