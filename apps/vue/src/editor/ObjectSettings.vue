<script setup lang="ts">
import type {DocumentBlock,ObjectBox,ObjectMode} from '../data/model'
const props=defineProps<{block:DocumentBlock;box:ObjectBox;pageCount:number}>()
const emit=defineEmits<{locate:[]}>()
function changeMode(e:Event) {
  const value=(e.target as HTMLSelectElement).value
  const mode=value==='auto'?'flow':value as ObjectMode
  props.block.autoWrap=value==='auto'
  const {page,x,y}=props.box
  props.block.position={page,x,y};props.block.mode=mode
  emit('locate')
}
function dimension(e:Event,axis:'width'|'height') {
  const v=(e.target as HTMLInputElement).valueAsNumber
  if(Number.isFinite(v)&&v>0) props.block[axis]=v
  else delete props.block[axis]
  emit('locate')
}
function coordinate(e:Event,axis:'x'|'y'|'page') {
  const value=(e.target as HTMLInputElement).valueAsNumber
  if(!Number.isFinite(value)) return
  const {x,y,page}=props.box
  props.block.position={x,y,page,[axis]:axis==='page'?Math.max(0,Math.min(props.pageCount-1,Math.round(value)-1)):value}
  emit('locate')
}
</script>
<template><div class="object-settings">
  <label class="field">Размещение<select :value="block.autoWrap&&(!block.mode||block.mode==='flow')?'auto':block.mode??'flow'" @change="changeMode">
    <option v-if="block.kind==='sketch'" value="auto">Авто · рядом с абзацем</option>
    <option value="flow">Между абзацами</option><option value="wrap">Обтекание текстом</option>
    <option value="front">Поверх текста</option><option value="behind">За текстом</option>
  </select></label>
  <details><summary>Размер и положение · {{Math.round(box.width)}} × {{Math.round(box.height)}} мм</summary>
    <div class="dimension-pair"><label class="field">Ширина, мм<input type="number" min="8" step=".1" :value="+box.width.toFixed(1)" @change="dimension($event,'width')"></label>
      <label class="field">Высота, мм<input type="number" min="4" step=".1" :value="+box.height.toFixed(1)" @change="dimension($event,'height')"></label></div>
    <button class="link-btn" @click="delete block.width;delete block.height;emit('locate')">Авторазмер</button>
    <template v-if="block.mode&&block.mode!=='flow'">
      <div class="dimension-pair"><label class="field">X, мм<input type="number" :value="+box.x.toFixed(1)" @change="coordinate($event,'x')"></label>
        <label class="field">Y, мм<input type="number" :value="+box.y.toFixed(1)" @change="coordinate($event,'y')"></label></div>
      <label class="field">На листе<input type="number" min="1" :max="pageCount" :value="box.page+1" @change="coordinate($event,'page')"></label>
    </template>
  </details>
</div></template>
