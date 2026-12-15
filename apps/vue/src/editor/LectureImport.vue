<script setup lang="ts">
import {computed,ref,onBeforeUnmount,onMounted} from 'vue'
import {lecturePrompt,parseLecture,type Lecture} from './lecture'
import {budget,maxBytes,maxOutput,rates,summarize} from './lecture-ai'

const emit=defineEmits<{insert:[content:Lecture]}>()
const modal=ref<HTMLDialogElement>(),promptField=ref<HTMLTextAreaElement>()
const examples=ref<HTMLDetailsElement>()
const speech=ref(false),frame=ref<HTMLIFrameElement>()
const audioHeight=ref(360)
function leaveSpeech(close:boolean,escape=false){
  const page=frame.value?.contentDocument
  if(escape&&page?.querySelector<HTMLElement>('#tip:not([hidden])')){
    page.querySelector<HTMLElement>('#tip')!.hidden=true
    return
  }
  if(page?.body?.dataset.unsaved==='true'&&!confirm('Закрыть аудио? Незавершённая запись и текст в этом окне пропадут.'))return
  speech.value=false
  if(close)modal.value?.close()
}
function receiveText(event:MessageEvent){
  if(!speech.value||!frame.value||event.source!==frame.value.contentWindow||event.origin!==location.origin)return
  if(event.data?.kind==='plottery-audio-height'&&Number.isFinite(event.data.height)){
    audioHeight.value=Math.max(240,Math.min(800,event.data.height))
    return
  }
  if(event.data?.kind!=='plottery-transcript'||typeof event.data.text!=='string'||!event.data.text.trim())return
  source.value+=(source.value.trim()?'\n\n':'')+event.data.text
  notice.value='Расшифровка добавлена. Проверьте текст перед вставкой.'
  speech.value=false
}
onMounted(()=>window.addEventListener('message',receiveText))
onBeforeUnmount(()=>window.removeEventListener('message',receiveText))
const source=ref(''),notice=ref(''),instructions=lecturePrompt()
const online=ref<HTMLDetailsElement>(),key=ref(''),answer=ref<string|null>(null),bill=ref(''),issue=ref('')
const busy=ref(false),estimate=computed(()=>budget(source.value,instructions))
const draft=computed(()=>answer.value??source.value)
let pending:AbortController|undefined
function cancel(){
  pending?.abort();pending=undefined;busy.value=false
  issue.value='Запрос остановлен. Если обработка началась, возможна оплата.'
}
function clearSession(){
  speech.value=false
  if(pending)cancel()
  key.value='';bill.value='';issue.value='';answer.value=null
  if(online.value)online.value.open=false
}
onBeforeUnmount(clearSession)
async function request(){
  if(busy.value||answer.value!==null)return
  const controller=pending=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),90000)
  busy.value=true;issue.value='';bill.value=''
  try{
    const reply=await summarize(source.value,instructions,key.value,controller.signal)
    if(pending!==controller)return
    answer.value=reply.text;bill.value=reply.bill
  }catch(e){
    if(pending===controller)issue.value=controller.signal.aborted?'Время ожидания истекло. Проверьте списания.':(e as Error).message
  }finally{
    clearTimeout(timeout)
    if(pending===controller){pending=undefined;busy.value=false}
  }
}
const result=computed(()=>{
  try{return {lecture:parseLecture(draft.value)}}
  catch(error){return {error:(error as Error).message}}
})
function open(text=''){
  clearSession()
  source.value=text;notice.value=''
  modal.value?.showModal()
}
function insert(lecture?:Lecture){
  if(!lecture)return
  modal.value?.close()
  emit('insert',lecture)
}
async function copy(){
  try{await navigator.clipboard.writeText(instructions);notice.value='Скопировано. Добавьте тему в сообщении для ИИ.'}
  catch{if(examples.value)examples.value.open=true;promptField.value?.focus();promptField.value?.select();notice.value='Выделенный текст можно скопировать вручную.'}
}
defineExpose({open})
</script>
<template>
  <button class="glyph-action" @mousedown.prevent @click="open()">Лекция из ИИ</button>
  <dialog class="image-dialog lecture" :class="{speech}" ref="modal" aria-labelledby="lecture-title" @close="clearSession" @cancel.prevent="leaveSpeech(true,true)">
    <header class="welcome-head"><h2 id="lecture-title">{{speech?'Речь в текст':'Лекция из ИИ'}}</h2><button class="dismiss" aria-label="Закрыть лекцию" @click="leaveSpeech(true)">×</button></header>
    <template v-if="speech">
      <iframe ref="frame" title="Локальное распознавание речи" src="./speech/index.html" allow="microphone" :style="{height:audioHeight+'px'}"/>
      <button class="link-btn" @click="leaveSpeech(false)">← Назад без переноса</button>
    </template>
    <template v-else>
    <p>Вставьте готовую лекцию для локального разбора или расшифровку, чтобы собрать конспект.</p>
    <div class="inline">
      <button v-if="answer===null" class="quiet" :disabled="busy" @click="speech=true">Речь в текст</button>
      <button class="link-btn" @click="copy">Скопировать промпт</button>
    </div>
    <p v-if="notice" role="status">{{notice}}</p>
    <details ref="examples"><summary>Формат и примеры</summary><textarea ref="promptField" aria-label="Промпт" readonly :value="instructions" rows="7"/></details>
    <label class="field">Текст лекции<textarea v-model="source" :readonly="busy||answer!==null" :rows="answer===null?6:3" placeholder="Заголовки, списки, схемы Mermaid, дроби и графики…"/></label>
    <details v-show="answer===null" class="online" ref="online">
      <summary>Собрать конспект через OpenRouter · эксперимент</summary>
      <p>DeepSeek V4 Flash получит текст из поля выше и инструкцию по оформлению. Удалите имена, данные пациентов и другие личные сведения.</p>
      <label class="field">Личный ключ OpenRouter<input type="password" v-model="key" autocomplete="off" :spellcheck="false" :disabled="busy" placeholder="sk-or-…"></label>
      <p><a href="https://openrouter.ai/settings/credits" target="_blank" rel="noreferrer">Пополнить баланс</a> · <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">Создать ключ</a></p>
      <p>Ключ хранится в памяти до закрытия окна. Ставки до ${{rates.prompt}} за миллион входных и ${{rates.completion.toFixed(2)}} за миллион выходных токенов.</p>
      <p v-if="estimate.size>maxBytes" role="alert">Сократите текст до 48 КБ или отправьте по частям.</p>
      <p v-else>С запасом около ${{estimate.cost.toFixed(5)}} за запрос. Ответ до {{maxOutput}} токенов. Фактическую стоимость сообщит провайдер.</p>
      <button v-if="busy" class="quiet" @click="cancel">Остановить запрос</button>
      <button v-else class="quiet" :disabled="!source.trim()||!key.trim()||estimate.size>maxBytes" @click="request">Отправить текст в OpenRouter</button>
      <p v-if="issue" role="alert">{{issue}}</p>
    </details>
    <p v-if="bill" role="status" class="meta">OpenRouter · {{bill}}</p>
    <template v-if="answer!==null">
      <label class="field">Проверьте конспект перед вставкой<textarea rows="7" v-model="answer"/></label>
      <button class="link-btn" @click="answer=null">Вернуться к исходнику</button>
    </template>
    <div v-if="result.error" class="output-error" role="alert">{{result.error}}</div>
    <p v-else-if="draft" class="meta">Символов {{result.lecture?.text.length}} · Вставок {{result.lecture?.blocks.length}}. Изменить их можно во вкладке «Вставки».</p>
    <div class="inline">
      <button class="primary" :disabled="busy||!draft.trim()||!!result.error" @click="insert(result.lecture)">Вставить лекцию</button>
      <button class="link-btn" :disabled="busy||!draft" @click="insert({text:draft,blocks:[]})">Как обычный текст</button>
    </div>
    </template>
  </dialog>
</template>
<style scoped>
.lecture{width:min(570px,94vw)}
.lecture.speech{width:min(710px,96vw)}
.lecture iframe{display:block;border:0;width:100%;max-height:65dvh}
.online a{color:var(--accent)}
.lecture textarea{display:block;width:100%;resize:vertical;padding:10px;font-size:.91rem;margin:6px 0}
.lecture details{margin:10px 0;color:var(--muted);font-size:.87rem}
.lecture summary{cursor:pointer}
.lecture .online{border-block:1px solid var(--line);padding:12px 0;line-height:1.45}
.online p{margin:10px 0}
.online input{width:100%;min-width:0}
.online button{white-space:normal}
.lecture .field{display:block}
.lecture .inline{flex-wrap:wrap}
.lecture .inline{margin-top:16px}
</style>
