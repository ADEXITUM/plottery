<script setup lang="ts">
import {computed,ref,watch} from 'vue'
import type {PointMm} from '../data/model'
import {bed,notebookStart,fromCarriageCorner} from './bed'
const props=defineProps<{offset?:PointMm;defaultMeasurement:boolean}>()
const emit=defineEmits<{save:[offset:PointMm];clear:[];restore:[]}>()
const x=ref(''),y=ref('')
watch(()=>props.offset,offset=>{
  x.value=offset?String(offset.x):''
  y.value=offset?String(offset.y):''
},{immediate:true})
const ready=computed(()=>[x.value,y.value].every(v=>v.trim()!==''&&Number.isFinite(Number(v))))
const check=computed(()=>props.offset&&fromCarriageCorner(notebookStart,props.offset))
function save(){if(ready.value) emit('save',{x:Number(x.value),y:Number(y.value)})}
</script>
<template>
  <h3>Ноль напечатанной линейки</h3>
  <p>Для SVG от угла используются замеры модели по кончику ручки. При собственной настройке укажите смещение от поднятого кончика у верхнего левого упора до нуля сетки.</p>
  <form @submit.prevent="save">
    <div class="dimension-pair">
      <label class="field">До нуля по X, мм<input type="number" step="0.1" :min="-bed.w+0.1" :max="bed.w" required :value="x" @input="x=($event.target as HTMLInputElement).value"></label>
      <label class="field">До нуля по Y, мм<input type="number" step="0.1" :min="-bed.h+0.1" :max="bed.h" required :value="y" @input="y=($event.target as HTMLInputElement).value"></label>
    </div>
    <p class="meta">Вправо и вниз — положительные значения, влево и вверх — отрицательные. Если метки совпадают, введите нули.</p>
    <button type="submit" class="quiet" :disabled="!ready">Сохранить замер</button>
  </form>
  <p role="status" class="bed-result">{{offset?(defaultMeasurement?'Исходный замер. ':'Ваш замер. ')+'X '+offset.x+' мм · Y '+offset.y+' мм':'Обе оси ожидают замера.'}}</p>
  <p v-if="check" class="meta">Для начала строки на {{notebookStart.x}} × {{notebookStart.y}} мм по линейке расстояние от угла каретки составит {{Number(check.x.toFixed(1))}} × {{Number(check.y.toFixed(1))}} мм.</p>
  <button v-if="offset" class="link-btn" @click="emit('clear')">Сбросить замер</button>
  <button v-if="!defaultMeasurement" class="link-btn" @click="emit('restore')">Вернуть исходный замер</button>
</template>
