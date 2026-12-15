<script setup lang="ts">
import {computed,ref,shallowRef,watch} from 'vue'
import TableEditor from './TableEditor.vue'
import {paragraphs} from '../data/paragraphs'
import type {DocumentBlock,Drawing,TracedDrawing} from '../data/model'
import SketchEditor from './sketch/SketchEditor.vue'
import ImageImport from './image/ImageImport.vue'
import {createDiagram} from '../rendering/diagram'
import DiagramInspector from './DiagramInspector.vue'
import ObjectSettings from './ObjectSettings.vue'
import type {DocumentPages} from '../rendering/document-layout'
import Icon from '../components/Icon.vue'
const blocks=defineModel<DocumentBlock[]>({required:true})
const selection=defineModel<string>('selection',{required:true})
const part=defineModel<string>('part',{required:true})
const props=defineProps<{text:string;pages:DocumentPages;insertAfter:number|null;imagePaste?:File}>()
const emit=defineEmits<{locate:[id:string];imageReceived:[]}>()
const positions=computed(()=>paragraphs(props.text))
const active=computed(()=>blocks.value.find(b=>b.id===selection.value))
const box=computed(()=>props.pages.box(selection.value))
const peers=computed(()=>blocks.value.filter(b=>b.mode&&b.mode!=='flow'&&b.id!==selection.value&&(b.mode==='behind')===(active.value?.mode==='behind')&&props.pages.pageOf(b.id)===box.value?.page))
function layer(up:boolean) {
  const b=active.value
  if(!b || !peers.value.length) return
  const result=blocks.value.filter(o=>o.id!==b.id)
  const peer=up?peers.value.at(-1)!:peers.value[0]
  result.splice(result.indexOf(peer)+(up?1:0),0,b);blocks.value=result
}
const names={table:'Таблица',fraction:'Дробь',graph:'График',diagram:'Схема',sketch:'Рисунок'} as const
const sketch=ref<string|null>(null),importId=ref<string|null>(null)
const importFile=shallowRef<File>()
const reopen=shallowRef<TracedDrawing>()
const imageSpace=computed(()=>props.pages.imageSpace(importId.value??'',props.insertAfter))
watch(()=>props.imagePaste,file=>{
  if(file){openImport('',file);emit('imageReceived')}
},{immediate:true})
const editing=computed(()=>blocks.value.find(b=>b.kind==='sketch' && b.id===(sketch.value??importId.value)))
function openImport(id:string,file?:File) {importFile.value=file;importId.value=id}
function closeImport() {importFile.value=undefined;reopen.value=undefined;importId.value=null}
function applySketch(drawing:Drawing) {
  const existing=editing.value
  if(existing?.kind==='sketch') existing.drawing=drawing
  else {
    const block:DocumentBlock={id:crypto.randomUUID(),kind:'sketch',after:props.insertAfter,drawing}
    blocks.value=[...blocks.value,block];selection.value=block.id;part.value=''
  }
  sketch.value=null;closeImport();emit('locate',selection.value)
}
function select(id:string) {
  selection.value=id
  const b=blocks.value.find(b=>b.id===id)
  part.value=b?.kind==='diagram'?b.nodes[0].id:''
  if(b) emit('locate',id)
}
function add(kind:DocumentBlock['kind']) {
  if(kind==='sketch') {sketch.value='';return}
  let block:DocumentBlock
  if(kind==='table')block={id:crypto.randomUUID(),kind,after:null,cells:[['Название','Значение'],['',''],['','']]}
  else if(kind==='diagram') block=createDiagram()
  else {
    const base={id:crypto.randomUUID(),after:null}
    block=kind==='fraction'?{...base,kind,numerator:'x + 1',denominator:'2'}:{...base,kind,points:'-2; 4\n-1; 1\n0; 0\n1; 1\n2; 4'}
  }
  block.after=props.insertAfter
  blocks.value=[...blocks.value,block]
  selection.value=block.id;part.value=block.kind==='diagram'?block.nodes[0].id:''
  emit('locate',block.id)
}
defineExpose({add,importImage:()=>openImport('')})
function remove() {
  const remaining=blocks.value.filter(b=>b.id!==selection.value)
  blocks.value=remaining
  const next=remaining.at(-1)
  selection.value=next?.id??'';part.value=next?.kind==='diagram'?next.nodes[0].id:''
  if(next) emit('locate',next.id)
}
function place(block:DocumentBlock,value:string) {
  block.after=value?Number(value):null
  emit('locate',block.id)
}
</script>
<template>
  <h2 class="inspector-title">Объекты на листе</h2>
  <div class="insert-palette">
    <button v-for="kind of (['diagram','sketch','fraction','graph'] as const)" :key="kind" :aria-label="'Добавить '+({diagram:'схему',sketch:'рисунок',fraction:'дробь',graph:'график'}[kind])" @click="add(kind)"><Icon :name="kind==='sketch'?'pen':kind"/>{{names[kind]}}</button>
  </div>
  <button class="quiet image-import-action" @click="openImport('')"><Icon name="image"/>Контуры по фото или рисунку</button>
  <p class="meta insert-position">Новая вставка появится {{insertAfter===null?'в конце текста':insertAfter===0?'в начале текста':'после абзаца '+insertAfter}}. Чтобы выбрать другое место, поставьте курсор в нужном абзаце.</p>
  <section v-if="blocks.length" class="object-inspector">
    <label class="field">Вставка в документе<select :value="selection" @change="select(($event.target as HTMLSelectElement).value)">
      <option disabled value="">Выберите вставку</option>
      <option v-for="(b,i) of blocks" :key="b.id" :value="b.id">{{i+1}} · {{names[b.kind]}} {{b.kind==='diagram'?'· '+(b.nodes[0]?.label||'Без подписи'):b.kind==='fraction'?'· '+b.numerator+' / '+b.denominator:''}}</option>
    </select></label>
    <div v-if="active" class="block-settings" :key="active.id">
      <ObjectSettings v-if="box" :block="active" :box="box" :page-count="pages.count" @locate="emit('locate',active.id)"/>
      <div v-if="active.mode&&active.mode!=='flow'&&peers.length" class="layer-actions"><button class="link-btn" @click="layer(true)">Поднять объект</button><button class="link-btn" @click="layer(false)">Опустить объект</button></div>
      <DiagramInspector v-if="active.kind==='diagram'" :diagram="active" v-model:part="part"/>
      <template v-else-if="active.kind==='sketch'">
        <button class="quiet edit-sketch" @click="sketch=active.id">Редактировать рисунок</button>
          <button class="link-btn" @click="openImport(active.id)">Заменить из файла</button>
          <button v-if="'strokes' in active.drawing&&active.drawing.originalId" class="link-btn"
            @click="reopen=active.drawing;openImport(active.id)">Изменить обводку</button>
      </template>
      <TableEditor v-else-if="active.kind==='table'" :table="active"/>
      <div v-else-if="active.kind==='fraction'" class="fraction-inputs"><label class="field">Числитель<input v-model="active.numerator" maxlength="64"></label><label class="field">Знаменатель<input v-model="active.denominator" maxlength="64"></label></div>
      <template v-else><label class="field">Координаты x; y<textarea v-model="active.points" rows="4" spellcheck="false"></textarea></label><p class="meta">По одной точке на строку, в порядке соединения.</p></template>
      <details v-if="!active.mode||active.mode==='flow'" class="placement"><summary>Место в тексте · {{active.after===0?'в начале':active.after && positions[active.after-1]?'после абзаца '+active.after:'в конце'}}</summary>
      <label class="field">Положение в тексте<select :value="active.after!==null && active.after<=positions.length?active.after:''" @change="place(active,($event.target as HTMLSelectElement).value)">
        <option value="">В конце текста</option><option value="0">В начале текста</option><option v-for="(pos,i) of positions" :key="i" :value="i+1">После абзаца {{i+1}} · {{pos.label}}</option>
      </select></label>
      <p class="meta">«В начале» ставит объект перед текстом. «В конце» сдвигает его вслед за текстом. Выберите абзац, чтобы оставить объект сразу после него.</p>
      </details>
      <button class="danger-btn remove-link" @click="remove"><Icon name="trash"/>Удалить {{active.kind==='diagram'?'схему':active.kind==='graph'?'график':active.kind==='sketch'?'рисунок':active.kind==='table'?'таблицу':'дробь'}}</button>
    </div>
  </section>
  <SketchEditor v-if="sketch!==null" :drawing="editing?.kind==='sketch'?editing.drawing:undefined" @close="sketch=null" @apply="applySketch"/>
  <ImageImport v-if="importId!==null" :space="imageSpace" :initial-file="importFile" :initial-drawing="reopen" @close="closeImport" @apply="applySketch"/>
</template>
