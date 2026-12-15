<script setup lang="ts">
import {computed,ref,onBeforeUnmount,onMounted,watch,watchEffect} from 'vue'
import {diagramDrawing} from '../rendering/diagram'
import type {RenderHand} from '../handwriting/engine'
import type {Lecture} from './lecture'
import {ask,tooLarge} from './lecture-ai'
import {formats,comparison,localTransform,transformResult,addedNumbers,type Format} from './transform'
import {generateLocal,megabytes,registry} from './local-models'

const props=defineProps<{source:string;hand:RenderHand}>()
const emit=defineEmits<{close:[];apply:[result:Lecture,append:boolean]}>()
const modal=ref<HTMLDialogElement>(),svg=ref<SVGSVGElement>()
const format=ref<Format>(/\n[ \t]+\S|\n\d+\.\d+|:\s*\n[-•]/.test(props.source)?'tree':'outline')
const method=ref<'rules'|'local'|'remote'>('rules')
const result=ref(''),status=ref(''),error=ref(''),seconds=ref(0)
const remaining=ref<number>(),busy=ref(false)
const notes={
  tree:'Одна строка — один узел. Добавьте пробелы перед дочерними узлами.',
  flow:'Каждая строка станет шагом. Стрелки идут в порядке строк.',
  brief:'Правила оставляют первое предложение каждого абзаца.',
  outline:'Можно поправить формулировки и отступы перед вставкой.',
  compare:'Разделите столбцы знаком |. На листе появится таблица с редактируемыми ячейками.'
}
let controller:AbortController|undefined
onMounted(()=>modal.value?.showModal())
onBeforeUnmount(()=>controller?.abort())
async function checkSize(){
  try{remaining.value=(await (await registry()).inventory()).find(row=>row.id==='qwen')?.remaining}
  catch{error.value='Хранилище браузера недоступно.'}
}
const drafts=new Map<string,string>()
watch([format,method],([kind,mode],previous)=>{
  if(previous?.length)drafts.set(previous.join('/'),result.value)
  result.value=drafts.get(kind+'/'+mode)??(mode==='rules'?localTransform(props.source,kind):'')
  status.value='';error.value='';seconds.value=0
  if(method.value==='local')void checkSize()
},{immediate:true})
const limit=computed(()=>method.value==='remote'&&tooLarge(props.source)?'Сократите выделение до 96 КБ.':
  method.value==='local'&&props.source.length>4000?'Для Qwen выделите до 4000 символов.':'')
const extra=computed(()=>busy.value||method.value==='rules'?[]:addedNumbers(props.source,result.value))
const preview=computed(()=>{
  if(busy.value||!result.value.trim())return {}
  try{
    const lecture=transformResult(result.value,format.value)
    const block=lecture.blocks[0]
    if(block?.kind==='diagram'){
      const drawing=diagramDrawing(block,props.hand,120)
      if(drawing.error)return {warning:drawing.error}
      return {lecture,drawing}
    }
    return {lecture,rows:format.value==='compare'?comparison(result.value):undefined}
  }catch(e){return {warning:(e as Error).message}}
})
watchEffect(()=>{
  const {drawing}=preview.value
  if(svg.value&&drawing)svg.value.replaceChildren(drawing.draw())
})
async function run(){
  if(busy.value||limit.value)return
  const task=controller=new AbortController(),signal=task.signal
  const start=performance.now()
  const tick=()=>seconds.value=Math.floor((performance.now()-start)/1000)
  const timer=setInterval(tick,1000)
  const previous=result.value
  busy.value=true;error.value='';seconds.value=0
  try{
    if(method.value==='remote'){
      status.value='Ждём ответ DeepSeek'
      const answer=await ask(props.source,format.value,signal)
      signal.throwIfAborted()
      result.value=answer.text
      status.value='Готово'+(answer.cost==null?'':' · $'+answer.cost.toFixed(6))
    }else{
      status.value='Проверяем файлы'
      const api=await registry()
      await api.install('qwen',signal,(n,total)=>{
        status.value='Загрузка · '+megabytes(n)+' из '+megabytes(total)+' · '+Math.floor(100*n/total)+'%'
      })
      remaining.value=0;result.value=''
      const answer=await generateLocal(props.source,format.value,signal,s=>status.value=s,delta=>result.value+=delta)
      signal.throwIfAborted()
      result.value=answer.text.replaceAll('**','')
      status.value=answer.truncated?'Достигнут лимит ответа. Проверьте конец текста':'Готово · проверьте факты'
    }
  }catch(e){
    result.value=previous
    status.value=signal.aborted?'Остановлено':''
    if(!signal.aborted)error.value=(e as Error).message
    if(method.value==='local')await checkSize()
  }finally{
    clearInterval(timer);tick();busy.value=false;controller=undefined
  }
}
</script>

<template>
  <dialog ref="modal" class="transform" aria-labelledby="transform-heading" @cancel.prevent="emit('close')">
    <header><h2 id="transform-heading">Преобразовать выделение</h2><button class="icon-button" aria-label="Закрыть" @click="emit('close')">×</button></header>
    <div class="formats" role="group" aria-label="Формат результата">
      <button v-for="(name,key) in formats" :key="key" :aria-pressed="format===key" :disabled="busy" @click="format=key">{{name}}</button>
    </div>
    <div class="columns">
      <section>
        <label for="method">Способ обработки</label>
        <select id="method" v-model="method" :disabled="busy">
          <option value="rules">Локально · по правилам</option>
          <option value="local">Qwen3 · на устройстве</option>
          <option value="remote">DeepSeek · через сервер</option>
        </select>
        <details :open="method==='remote'">
          <summary>Исходный текст · {{source.length}} зн.</summary>
          <p class="source">{{source}}</p>
        </details>
        <template v-if="method!=='rules'">
          <p v-if="method==='local'">Эксперимент. Qwen работает на процессоре, текст остаётся в браузере. Возможны ошибки и повторы.</p>
          <p v-else>Только выделенный текст уйдёт через сервер студии в OpenRouter и DeepSeek. Уберите личные данные. Лимит ответа — 2400 токенов.</p>
          <p v-if="limit" role="alert">{{limit}}</p>
          <button v-else-if="busy" class="quiet" @click="controller?.abort()">Остановить</button>
          <button v-else class="quiet" :disabled="method==='local'&&remaining==null" @click="run">{{method==='remote'?'Отправить в DeepSeek':remaining?'Скачать '+megabytes(remaining)+' и запустить':'Запустить Qwen'}}</button>
          <p v-if="status" role="status">{{status}} · {{seconds}} с</p>
          <p v-if="error" role="alert">{{error}}</p>
        </template>
      </section>
      <section>
        <label for="transformed">Результат</label>
        <textarea id="transformed" v-model="result" :readonly="busy" rows="7" placeholder="Здесь появится результат обработки"/>
        <p v-if="format!=='brief'||method==='rules'">{{notes[format]}}</p>
        <p v-if="extra.length" role="alert">Проверьте числа, которых нет в выделении — {{extra.slice(0,8).join(', ')}}.</p>
        <p v-if="preview.warning" role="alert">{{preview.warning}}</p>
        <svg v-if="preview.drawing" ref="svg" role="img" :aria-label="preview.drawing.description" :viewBox="'0 0 '+preview.drawing.width+' '+preview.drawing.height" stroke="currentColor" fill="none"/>
        <div v-if="preview.rows" class="table-wrap">
          <table><tbody><tr v-for="(row,i) in preview.rows" :key="i"><td v-for="(cell,j) in row" :key="j">{{cell}}</td></tr></tbody></table>
        </div>
      </section>
    </div>
    <footer>
      <button class="quiet" :disabled="!preview.lecture" @click="preview.lecture&&emit('apply',preview.lecture,true)">Вставить ниже</button>
      <button class="primary" :disabled="!preview.lecture" @click="preview.lecture&&emit('apply',preview.lecture,false)">Заменить выделение</button>
    </footer>
  </dialog>
</template>

<style scoped>
.transform {width:min(840px,95vw);max-height:92dvh;overflow:auto;padding:clamp(14px,3vw,26px);border:1px solid var(--line);border-radius:18px;background:var(--surface);color:var(--text)}
.transform::backdrop {background:#10252e73}
header,footer,.formats {display:flex;align-items:center;gap:6px}
header {justify-content:space-between}
.formats {flex-wrap:wrap;border-bottom:1px solid var(--line);padding:14px 0;margin-bottom:20px}
.formats button {color:var(--muted);font-weight:600;padding:7px 12px;border-radius:10px;font-size:.9rem}
.formats [aria-pressed=true] {color:var(--accent);background:var(--tint)}
.columns {display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:24px}
section {min-width:0;display:flex;flex-direction:column;gap:10px}
label {font-size:.93rem;font-weight:600}
textarea {resize:vertical;line-height:1.5;font-size:.95rem;padding:12px;min-height:96px}
summary {cursor:pointer;color:var(--accent);font-weight:550}
summary,p,table {font-size:.86rem;overflow-wrap:anywhere}
p {color:var(--muted)}
.source {white-space:pre-wrap;max-height:190px;overflow:auto;padding:10px 0}
[role=alert] {color:var(--text);border-left:3px solid #d69339;padding-left:10px}
svg {width:100%;max-height:220px;stroke-linecap:round;stroke-linejoin:round}
.table-wrap {overflow:auto}
table {width:100%;border-collapse:collapse}
td {border:1px solid var(--line);padding:6px}
tr:first-child {background:var(--tint)}
footer {justify-content:flex-end;margin-top:20px;flex-wrap:wrap;gap:10px}
@media(max-width:650px){
  .columns {grid-template-columns:minmax(0,1fr);gap:18px}
  .formats button {font-size:.83rem;padding:6px 8px}
  footer button {flex:1 1 100%}
}
</style>
