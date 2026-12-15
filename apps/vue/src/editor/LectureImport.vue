<script setup lang="ts">
import {computed,ref,onBeforeUnmount,onMounted,nextTick} from 'vue'
import {lecturePrompt,parseLecture,type Lecture} from './lecture'
import {ask,available,tooLarge} from './lecture-ai'

const emit=defineEmits<{insert:[content:Lecture];notes:[text:string]}>()
const modal=ref<HTMLDialogElement>(),frame=ref<HTMLIFrameElement>(),promptField=ref<HTMLTextAreaElement>()
const modes={text:'Текст',speech:'Речь в текст',generate:'Генерация'}
type Mode=keyof typeof modes
const mode=ref<Mode>('text'),source=ref(''),topic=ref(''),transcript=ref('')
const answers=ref<Partial<Record<Mode,string>>>({}),bills=ref<Partial<Record<Mode,number>>>({})
const audioHeight=ref(330),mountedAudio=ref(false),decoding=ref(false),recording=ref(false)
const notice=ref(''),issue=ref(''),ready=ref<boolean>(),busy=ref(false),post=ref(false)
const input=computed(()=>mode.value==='speech'?transcript.value:mode.value==='text'?source.value:topic.value)
const answer=computed(()=>answers.value[mode.value])
const draft=computed(()=>answer.value??(mode.value==='generate'?'':input.value))
const instructions=computed(()=>lecturePrompt()+'\n'+topic.value.trim())
const result=computed(()=>{
  try{return {lecture:parseLecture(draft.value)}}
  catch(error){return {error:(error as Error).message}}
})
const canInsert=computed(()=>!busy.value&&!!draft.value.trim()&&(mode.value!=='speech'||!decoding.value&&!recording.value))
let pending:AbortController|undefined,probe:AbortController|undefined
function clearSession(){
  pending?.abort();pending=undefined;probe?.abort();busy.value=false
  mountedAudio.value=recording.value=decoding.value=false
  source.value=topic.value=transcript.value=notice.value=issue.value=''
  answers.value={};bills.value={};ready.value=undefined;post.value=false
}
function open(text='',tab:Mode='text'){
  clearSession()
  source.value=text;mode.value='text'
  select(tab)
  modal.value?.showModal()
}
function checkServer(){
  if(ready.value!==undefined)return
  probe?.abort()
  const check=probe=new AbortController()
  available(check.signal).then(ok=>{if(!check.signal.aborted)ready.value=ok})
}
function select(tab:Mode){
  if(mode.value===tab)return
  frame.value?.contentDocument?.querySelector('audio')?.pause()
  if(tab==='speech')mountedAudio.value=true
  if(tab==='generate')checkServer()
  mode.value=tab
  issue.value=notice.value='';post.value=false
}
function close(escape=false){
  const doc=frame.value?.contentDocument
  const tip=doc?.querySelector<HTMLElement>('#tip:not([hidden])')
  if(escape&&mode.value==='speech'&&tip){tip.hidden=true;return}
  if(busy.value){cancel();return}
  if(doc?.body?.dataset.unsaved==='true'&&!confirm('Закрыть окно? Несохранённая запись или расшифровка пропадёт.'))return
  modal.value?.close()
}
function receive(event:MessageEvent){
  if(!frame.value||event.source!==frame.value.contentWindow||event.origin!==location.origin)return
  const data=event.data
  if(data?.kind==='plottery-audio-escape'&&mode.value==='speech'){close(true);return}
  if(data?.kind==='plottery-audio-height'&&Number.isFinite(data.height)&&data.height>2){
    audioHeight.value=Math.max(160,Math.ceil(data.height))
  }
  if(data?.kind!=='plottery-audio-state'||typeof data.text!=='string')return
  recording.value=!!data.recording
  decoding.value=!!data.busy
  transcript.value=data.text
  if(data.busy&&mode.value==='speech')post.value=false
}
onMounted(()=>window.addEventListener('message',receive))
onBeforeUnmount(()=>{window.removeEventListener('message',receive);clearSession()})
function cancel(){
  pending?.abort();pending=undefined;busy.value=false
  issue.value='Запрос остановлен. Исходный текст сохранён.'
}
async function request(){
  if(!ready.value||busy.value||answer.value!==undefined||!input.value.trim()||tooLarge(input.value))return
  const tab=mode.value
  if(tab==='speech'&&(decoding.value||recording.value))return
  const controller=pending=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),90000)
  busy.value=true;issue.value=''
  try{
    const reply=await ask(input.value,tab==='generate'?'generate':'summary',controller.signal)
    if(pending!==controller)return
    answers.value[tab]=reply.text;bills.value[tab]=reply.cost
    await nextTick()
    modal.value?.querySelector<HTMLTextAreaElement>('.answer')?.focus()
  }catch(e){
    if(pending===controller)issue.value=controller.signal.aborted?'Время ожидания истекло.':(e as Error).message
  }finally{
    clearTimeout(timeout)
    if(pending===controller){pending=undefined;busy.value=false}
  }
}
function insert(lecture?:Lecture){
  if(!lecture||!canInsert.value)return
  const audio=frame.value?.contentDocument?.body?.dataset
  if(audio?.unsaved==='true'&&(mode.value!=='speech'||audio.unsavedRecording==='true'||answer.value!==undefined)
    &&!confirm('Вставить текст и закрыть окно? Несохранённое аудио и исходная расшифровка будут потеряны.'))return
  modal.value?.close()
  emit('insert',lecture)
}
async function copy(){
  try{await navigator.clipboard.writeText(instructions.value);notice.value='Промпт скопирован. Вставьте его в свой чат.'}
  catch{
    const node=promptField.value
    if(node){node.closest('details')!.open=true;node.focus();node.select()}
    notice.value='Выделенный текст можно скопировать вручную.'
  }
}
function allowNotes(){
  return frame.value?.contentDocument?.body?.dataset.unsaved!=='true'||confirm('Создать конспект и закрыть окно? Сначала сохраните нужные аудиофайлы и исходную расшифровку.')
}
defineExpose({open,allowNotes,finish:()=>modal.value?.close()})
</script>
<template>
  <dialog class="image-dialog lecture" ref="modal" aria-labelledby="lecture-title" @close="clearSession" @cancel.prevent="close(true)">
    <header class="welcome-head"><h2 id="lecture-title">ИИ-возможности</h2><button class="dismiss" aria-label="Закрыть ИИ-возможности" @click="close()">×</button></header>
    <div class="lecture-tabs" role="group" aria-label="Выберите задачу">
      <button v-for="(label,tab) in modes" :key="tab" :aria-pressed="mode===tab" :disabled="busy||recording" @click="select(tab)">{{ label }}</button>
    </div>
    <template v-if="answer===undefined">
      <div v-if="mode==='text'">
        <label class="field">Текст лекции<textarea v-model="source" :readonly="busy" rows="8" placeholder="Вставьте готовый текст или ответ из чата…"/></label>
        <p>Заголовки, списки, схемы Mermaid, дроби и графики разбираются на устройстве.</p>
      </div>
      <div v-else-if="mode==='generate'">
        <label class="field">Тема лекции<textarea v-model="topic" :readonly="busy" rows="3" placeholder="Например, мышцы плеча и их функции. Кратко, со схемой."/></label>
      </div>
    </template>
    <iframe v-if="mountedAudio" v-show="mode==='speech'&&answer===undefined" :inert="busy" ref="frame"
      title="Локальное распознавание речи" src="./speech/index.html" allow="microphone" :style="{height:audioHeight+'px'}"/>
    <template v-if="answer===undefined">
      <template v-if="mode==='generate'||(input.trim()&&(mode!=='speech'||!decoding&&!recording))">
        <button v-if="mode!=='generate'" class="toggle" :aria-expanded="post" :disabled="busy" @click="post=!post; if(post)checkServer()">
          {{ mode==='speech'?'Обработка расшифровки с ИИ':'Собрать конспект с ИИ' }}<span aria-hidden="true">{{post?'−':'+'}}</span>
        </button>
        <div v-if="mode==='generate'||post" class="cloud">
          <strong>{{mode==='generate'?'Генерация по теме':'Краткий конспект'}} · DeepSeek Flash</strong>
          <p v-if="ready===false">Сервер ИИ пока не подключён. {{mode==='generate'?'Скопируйте промпт для своего чата.':'Можно вставить исходный текст.'}}</p>
          <p v-else-if="ready===undefined">Проверяем доступность сервера…</p>
          <template v-else>
            <p>Через сервер Plottery в OpenRouter уйдёт только {{mode==='generate'?'тема':'текст из поля выше'}}. Уберите личные данные. Проверьте ответ перед вставкой.</p>
            <p v-if="tooLarge(input)" role="alert">Сократите текст до 96 КБ.</p>
            <button v-if="busy" class="quiet" @click="cancel">Остановить запрос</button>
            <button v-else :class="mode==='generate'?'primary':'quiet'" :disabled="!input.trim()||tooLarge(input)" @click="request">{{mode==='generate'?'Сгенерировать лекцию':'Отправить текст и собрать конспект'}}</button>
          </template>
          <p v-if="issue" role="alert">{{issue}}</p>
        </div>
      </template>
      <div v-if="mode==='generate'" class="external">
        <div class="actions"><strong>В своём чате</strong><button class="quiet" @click="copy">Скопировать промпт</button></div>
        <p>Промпт включает тему и формат вставок. Готовый ответ вставьте во вкладке «Текст».</p>
        <details><summary>Формат и примеры</summary><textarea ref="promptField" aria-label="Промпт" readonly :value="instructions" rows="6"/></details>
        <p v-if="notice" role="status">{{notice}}</p>
      </div>
    </template>
    <template v-else>
      <label class="field">Проверьте результат перед вставкой<textarea class="answer" rows="9" v-model="answers[mode]"/></label>
      <div class="actions">
        <button class="link-btn" @click="delete answers[mode]">Вернуться к исходнику</button>
        <small v-if="bills[mode]!=null">Расход сервера · ${{bills[mode]?.toFixed(6)}}</small>
      </div>
    </template>
    <footer v-if="answer!==undefined||mode==='text'||(mode==='speech'&&canInsert)">
      <p v-if="result.error" class="output-error" role="alert">{{result.error}}</p>
      <p v-else-if="draft">Символов {{result.lecture?.text.length}} · Вставок {{result.lecture?.blocks.length}}</p>
      <div class="actions">
        <button class="quiet" :disabled="!canInsert" @click="emit('notes',draft)">Умный конспект</button>
        <button class="primary" :disabled="!canInsert||!!result.error" @click="insert(result.lecture)">{{mode==='speech'&&answer===undefined?'Вставить расшифровку':'Вставить лекцию'}}</button>
        <button v-if="result.error||result.lecture?.text!==draft||result.lecture?.blocks.length" class="link-btn" :disabled="!canInsert" @click="insert({text:draft,blocks:[]})">Как обычный текст</button>
      </div>
    </footer>
  </dialog>
</template>
<style scoped>
.lecture{width:min(660px,96vw);font-size:.93rem;line-height:1.5}
.lecture h2{margin:0;font-size:1.32rem}
.lecture-tabs{display:grid;grid-template-columns:1fr 1.4fr 1.2fr;background:var(--bg);padding:4px;border-radius:12px;gap:3px;margin:18px 0 20px}
.lecture-tabs button{font-weight:600;font-size:.9rem;color:var(--muted);padding:9px 2px;border-radius:9px}
.lecture-tabs button[aria-pressed=true]{color:var(--accent);background:var(--surface);box-shadow:var(--shadow)}
.lecture iframe{display:block;border:0;width:100%}
.lecture .field{display:block;font-size:.92rem;font-weight:600}
.lecture textarea{display:block;width:100%;resize:vertical;font-size:.94rem;line-height:1.55;font-family:inherit;font-weight:400;padding:12px;margin:7px 0;border-radius:10px;border:1px solid var(--line);background:var(--surface);color:var(--text)}
.lecture p,.lecture small{font-size:.86rem;color:var(--muted);margin:7px 0 0}
.lecture [role=alert]{color:var(--text);font-weight:600}
.actions,.toggle{display:flex;flex-wrap:wrap;align-items:center;gap:9px 14px;justify-content:space-between}
.toggle{color:var(--accent);font-weight:600;width:100%;font-size:.9rem;padding:12px 0 4px;margin-top:8px}
.toggle span{font-size:1.24rem}
.cloud{background:var(--bg);border-radius:12px;padding:14px 16px;margin-top:12px}
.cloud button{margin-top:12px;white-space:normal}
.external,footer{margin-top:18px;padding-top:14px;border-top:1px solid var(--line)}
.lecture footer p{margin:0 0 12px}
footer .actions{justify-content:flex-start}
details{font-size:.87rem;color:var(--muted);margin-top:8px}
summary{cursor:pointer}
@media(max-width:480px){.lecture-tabs button{font-size:.8rem}.lecture{padding:14px}.lecture-tabs{margin:14px 0}.lecture h2{font-size:1.15rem}}
</style>
