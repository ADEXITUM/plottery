<script setup lang="ts">
import {computed} from 'vue'
import type {LetterDocument} from '../data/model'
import {handwritingPercent} from '../data/notebook-paper'
const props=defineProps<{doc:LetterDocument}>()
const value=computed({get:()=>handwritingPercent(props.doc),set:(v:number)=>{props.doc.handwritingPercent=v}})
</script>
<template>
  <label class="handwriting-size"><span>Размер почерка</span>
    <select v-model="value" aria-label="Размер почерка">
      <option v-for="n in 21" :key="n" :value="45+n*5">{{45+n*5}} %</option>
    </select>
  </label>
</template>
<style scoped>
.handwriting-size{display:inline-flex;align-items:center;gap:.6rem;font-size:.88rem}
.handwriting-size select{width:auto;min-width:5rem;padding:.35rem .55rem;font:inherit;color:var(--text);background:var(--surface);border:1px solid var(--line);border-radius:.5rem}
</style>
