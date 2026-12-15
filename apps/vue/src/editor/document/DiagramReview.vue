<script setup lang="ts">
import {computed,ref,onBeforeUnmount,onMounted,watchEffect,watch} from 'vue'
import {analyzeDiagram} from '../lecture-ai'
import {toDiagram,parseDiagram,prepareCrop,type Draft} from './diagram-review'
import {diagramDrawing} from '../../rendering/diagram'
import type {RenderHand} from '../../handwriting/engine'
const props=defineProps<{source:string;hand:RenderHand;previous?:Draft}>()
const emit=defineEmits<{back:[];accept:[draft:Draft]}>()
const draft=ref<Draft>(),crop=ref(''),issue=ref(''),busy=ref(false),checked=ref(false),cost=ref<number>()
const back=ref<HTMLButtonElement>(),svg=ref<SVGSVGElement>()
const task=new AbortController()
onBeforeUnmount(()=>task.abort())
onMounted(async()=>{
  back.value?.focus()
  if(props.previous)draft.value=JSON.parse(JSON.stringify(props.previous))
  try{crop.value=await prepareCrop(props.source)}
  catch{issue.value='Выберите область поменьше или оставьте локальную обводку.'}
})
async function send(){
  if(busy.value||!crop.value)return
  busy.value=true;issue.value='';cost.value=undefined
  try{
    const answer=await analyzeDiagram(crop.value,task.signal)
    cost.value=answer.cost
    draft.value=parseDiagram(answer.text)
  }catch(e){issue.value=(e as Error).message}
  finally{busy.value=false}
}
const preview=computed(()=>{
  if(!draft.value)return {}
  try{
    const drawing=diagramDrawing(toDiagram(draft.value),props.hand,120)
    return {drawing,error:drawing.error}
  }catch(e){return {error:(e as Error).message}}
})
watchEffect(()=>{
  const {drawing}=preview.value
  if(drawing&&svg.value)svg.value.replaceChildren(drawing.draw())
})
watch(draft,()=>checked.value=false,{deep:true})
function removeNode(i:number){
  const d=draft.value!
  d.nodes.splice(i,1)
  d.edges=d.edges.filter(e=>!e.includes(i+1)).map(([a,b])=>[a>i+1?a-1:a,b>i+1?b-1:b])
}
</script>

<template>
  <section class="review">
    <header>
      <button class="quiet" ref="back" @click="emit('back')">← {{busy?'Остановить':'К документу'}}</button>
      <h2 id="review-title">Схема из рисунка</h2>
    </header>
    <div class="split">
      <div>
        <h3>Исходная область</h3>
        <img v-if="crop" :src="crop" alt="Выделенная часть страницы">
        <template v-if="preview.drawing">
          <h3>На листе</h3>
          <svg ref="svg" :viewBox="'0 0 '+preview.drawing.width+' '+preview.drawing.height" stroke="currentColor" fill="none" role="img" :aria-label="preview.drawing.description"/>
        </template>
      </div>
      <div>
        <p v-if="cost!=null" role="status">Стоимость запроса · {{'$'+cost.toFixed(7)}}</p>
        <template v-if="!draft">
          <h3>Распознать узлы и стрелки</h3>
          <p>Для простых схем до 9 узлов и 3 уровней. Подписи и связи можно будет исправить перед вставкой.</p>
          <p>Сервер студии отправит только показанный фрагмент через OpenRouter в Google Gemini 2.5 Flash Lite. Убедитесь, что в нём нет личных данных.</p>
          <small>На тестовой схеме с тремя узлами запрос стоил около $0,00005. Точная стоимость зависит от изображения и ответа.</small>
          <details><summary>Лимиты запроса</summary><small>Одно изображение до 768 × 768, ответ до 900 токенов. Предел ставки за изображение $0,00015, за миллион токенов входа и ответа $0,10 и $0,40 соответственно.</small></details>
          <p v-if="issue" role="alert">{{issue}}</p>
          <p v-if="busy" role="status">Распознаём схему…</p>
          <button v-else class="primary" :disabled="!crop" @click="send">Отправить фрагмент</button>
          <button class="quiet" @click="emit('back')">Оставить обводку</button>
        </template>
        <template v-else>
          <h3>Подписи</h3>
          <div class="row" v-for="(_,i) in draft.nodes" :key="'n'+i">
            <label :for="'node-'+i">{{i+1}}</label>
            <input :id="'node-'+i" v-model="draft.nodes[i]" maxlength="42" :aria-label="'Подпись узла '+(i+1)">
            <button class="icon-button" :aria-label="'Убрать узел '+(i+1)" :disabled="draft.nodes.length<=2" @click="removeNode(i)">×</button>
          </div>
          <button v-if="draft.nodes.length<9" class="link-btn" @click="draft.nodes.push('')">+ Узел</button>
          <h3>Стрелки</h3>
          <div class="row" v-for="(edge,i) in draft.edges" :key="'e'+i">
            <template v-for="j in [0,1]" :key="j">
              <span v-if="j">→</span>
              <select v-model="edge[j]" :aria-label="(j?'Конец':'Начало')+' стрелки '+(i+1)">
                <option v-for="(name,n) in draft.nodes" :key="n" :value="n+1">{{n+1}} · {{name}}</option>
              </select>
            </template>
            <button class="icon-button" :aria-label="'Убрать стрелку '+(i+1)" @click="draft.edges.splice(i,1)">×</button>
          </div>
          <button v-if="draft.edges.length<12" class="link-btn" @click="draft.edges.push([1,2])">+ Стрелка</button>
          <p v-if="preview.error" role="alert">{{preview.error}}</p>
          <label v-else class="check"><input type="checkbox" v-model="checked"> Подписи и стрелки сверены с оригиналом</label>
          <button class="primary" :disabled="!checked||!!preview.error" @click="emit('accept',draft)">Принять схему</button>
        </template>
      </div>
    </div>
  </section>
</template>
<style scoped>
.review{overflow:auto;padding:clamp(14px,3vw,30px);width:min(100%,1060px);margin-inline:auto}
header,.row{display:flex;align-items:center;gap:10px}
header{flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:16px}
.split{display:grid;grid-template-columns:1.2fr 1fr;gap:clamp(18px,4vw,50px);margin-top:22px;font-size:.93rem}
.split>div{display:flex;flex-direction:column;min-width:0;gap:12px;align-items:stretch}
.split>div:first-child{align-self:start;position:sticky;top:0}
h3{margin:0;font-size:1rem}
img,svg{width:100%;height:auto;max-height:31dvh;object-fit:contain;border:1px solid var(--line);padding:10px;border-radius:12px}
img{background:white}
svg{stroke-linecap:round;stroke-linejoin:round}
small{color:var(--muted)}
summary{cursor:pointer;font-size:.86rem;color:var(--accent)}
select,input:not([type=checkbox]){flex:1;min-width:0;padding:7px 10px}
select{padding-right:24px;text-overflow:ellipsis}
.row button{flex:none}
.link-btn{align-self:flex-start}
[role=alert]{padding:10px;background:#ec9b4026;border-radius:10px}
@media(max-width:720px){.split{grid-template-columns:1fr}.split>div:first-child{position:static}}
</style>
