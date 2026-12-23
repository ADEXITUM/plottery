<script setup lang="ts">
import type {Hand} from '../data/model'
import {axes,axisValue} from './fit'
const draft=defineModel<Hand>({required:true})
defineProps<{basic?:boolean}>()
const emit=defineEmits<{reset:[]}>()
function setAxis(key:typeof axes[number]['key'],event:Event){
  const value=(event.target as HTMLInputElement).valueAsNumber
  draft.value={...draft.value,[key]:value,locked:[...new Set([...draft.value.locked,key])]}
}
</script>

<template>
  <div class="axis-list">
    <label v-for="axis in basic?axes.slice(0,2):axes" :key="axis.key">
      <span>{{axis.name}}</span><output>{{axisValue(draft,axis)}}{{axis.unit}}</output>
      <input type="range" :aria-label="axis.name" :min="axis.min" :max="axis.max" :value="axisValue(draft,axis)" @input="setAxis(axis.key,$event)">
    </label>
    <label v-if="!basic">Форма соединений
      <select aria-label="Форма соединений" :value="draft.connection??'balanced'" @change="draft={...draft,connection:($event.target as HTMLSelectElement).value as Hand['connection']}">
        <option value="balanced">Смешанные</option><option value="flat">Прямые</option>
        <option value="wave">Волной</option><option value="arch">Дугой</option>
      </select>
    </label>
    <button v-if="!basic" class="link-btn" @click="emit('reset')">Сбросить параметры</button>
  </div>
</template>

<style scoped>
.axis-list{display:grid;gap:8px}
.axis-list label{display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:.86rem}
.axis-list output{color:var(--muted);font-variant-numeric:tabular-nums}
.axis-list input[type=range]{grid-column:1/-1;margin:0;width:100%;min-height:20px}
.axis-list button{justify-self:start}
input{accent-color:var(--accent)}
</style>
