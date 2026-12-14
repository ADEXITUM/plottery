<script setup lang="ts">
import Icon from '../components/Icon.vue'
import {computed,ref,watch} from 'vue'
import {addDiagramNode} from '../rendering/diagram'
import type {DiagramBlock} from '../data/model'
const props=defineProps<{diagram:DiagramBlock}>()
const part=defineModel<string>('part',{required:true})
const connecting=ref(false),from=ref(''),to=ref(''),arrow=ref(true)
const node=computed(()=>props.diagram.nodes.find(n=>n.id===part.value))
const edge=computed(()=>props.diagram.edges.find(e=>e.id===part.value))
const name=(id:string)=>props.diagram.nodes.find(n=>n.id===id)?.label||'Без подписи'
watch([()=>props.diagram.id,part],()=>{connecting.value=false})
function add() { part.value=addDiagramNode(props.diagram).id }
function beginConnection() {
  from.value=node.value?.id??props.diagram.nodes[0].id
  to.value=props.diagram.nodes.find(n=>n.id!==from.value)!.id
  connecting.value=true
}
const duplicate=computed(()=>props.diagram.edges.find(e=>
  (e.from===from.value && e.to===to.value)||(e.from===to.value && e.to===from.value)))
function connect() {
  if(from.value===to.value) return
  if(duplicate.value) {part.value=duplicate.value.id;connecting.value=false;return}
  const e={id:crypto.randomUUID(),from:from.value,to:to.value,arrow:arrow.value}
  props.diagram.edges.push(e);part.value=e.id;connecting.value=false
}
function removePart() {
  const id=part.value
  if(node.value && props.diagram.nodes.length===1) return
  props.diagram.edges=props.diagram.edges.filter(e=>e.id!==id&&e.from!==id&&e.to!==id)
  props.diagram.nodes=props.diagram.nodes.filter(n=>n.id!==id)
  part.value=props.diagram.nodes[0].id
}
function reverse() {
  if(edge.value) [edge.value.from,edge.value.to]=[edge.value.to,edge.value.from]
}
</script>
<template>
  <div class="diagram-tools">
    <p class="muted">Перетаскивайте блоки на листе. Нажмите на блок или связь, чтобы изменить их.</p>
    <div class="inline"><button class="quiet" @click="add">Добавить блок</button>
      <button class="quiet" :disabled="diagram.nodes.length<2" @click="beginConnection">Соединить блоки</button></div>
    <template v-if="connecting">
      <label class="field">Откуда<select v-model="from"><option v-for="n of diagram.nodes" :key="n.id" :value="n.id">{{name(n.id)}}</option></select></label>
      <label class="field">Куда<select v-model="to"><option v-for="n of diagram.nodes" :key="n.id" :value="n.id">{{name(n.id)}}</option></select></label>
      <label v-if="!duplicate" class="check"><input type="checkbox" v-model="arrow">Стрелка на конце</label>
      <div class="inline"><button class="small-action" :disabled="from===to" @click="connect">{{duplicate?'Открыть связь':'Соединить'}}</button><button class="link-btn" @click="connecting=false">Отмена</button></div>
    </template>
    <template v-else>
      <label class="field">Элемент схемы<select v-model="part">
        <optgroup label="Блоки"><option v-for="n of diagram.nodes" :key="n.id" :value="n.id">{{name(n.id)}}</option></optgroup>
        <optgroup v-if="diagram.edges.length" label="Связи"><option v-for="e of diagram.edges" :key="e.id" :value="e.id">{{name(e.from)}} {{e.arrow?'→':'—'}} {{name(e.to)}}</option></optgroup>
      </select></label>
      <template v-if="node">
        <label class="field">Подпись блока<input v-model="node.label" maxlength="48" placeholder="Без подписи"></label>
        <details><summary>Положение блока</summary>
          <label class="field">По горизонтали<input v-model.number="node.x" type="range" min="0" max="1" step=".01"></label>
          <label class="field">По вертикали<input v-model.number="node.y" type="range" min="0" max="1" step=".01"></label>
        </details>
      </template>
      <template v-if="edge">
        <label class="check"><input type="checkbox" v-model="edge.arrow">Стрелка на конце</label>
        <button v-if="edge.arrow" class="quiet" @click="reverse">Развернуть стрелку</button>
      </template>
      <button v-if="edge || diagram.nodes.length>1" class="danger-btn remove-link" @click="removePart"><Icon name="trash"/>{{edge?'Удалить связь':'Удалить блок'}}</button>
    </template>
  </div>
</template>
