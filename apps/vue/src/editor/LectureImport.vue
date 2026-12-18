<script setup lang="ts">
import {computed,ref,onBeforeUnmount,onMounted,nextTick} from 'vue'
import {lecturePrompt,parseLecture,reviewLecture,type Lecture} from './lecture'
import {formats} from './lecture-format'
import {ask,available,tooLarge} from './lecture-ai'

const emit=defineEmits<{insert:[content:Lecture];notes:[text:string]}>()
const modal=ref<HTMLDialogElement>(),frame=ref<HTMLIFrameElement>(),promptField=ref<HTMLTextAreaElement>()
const cloud=import.meta.env.VITE_EDITION!=='pro'
const modes={text:'Текст',speech:'Речь в текст',generate:cloud?'Генерация':'Запрос для чата'}
type Mode=keyof typeof modes
const mode=ref<Mode>('text'),source=ref(''),topic=ref(''),transcript=ref('')
const answers=ref<Partial<Record<Mode,string>>>({}),bills=ref<Partial<Record<Mode,number>>>({})
const audioHeight=ref(330),mountedAudio=ref(false),decoding=ref(false),recording=ref(false)
const notice=ref(''),issue=ref(''),ready=ref<boolean>(),busy=ref(false),post=ref(false)
const input=computed(()=>mode.value==='speech'?transcript.value:mode.value==='text'?source.value:topic.value)
const external=ref(false),editing=ref<Partial<Record<Mode,boolean>>>({}),generatedTopic=ref(''),partial=ref(''),elapsed=ref(0)
const originals=ref<Partial<Record<Mode,string>>>({})
const answer=computed(()=>editing.value[mode.value]?undefined:answers.value[mode.value])
const original=computed(()=>originals.value[mode.value])
const recovery=computed(()=>original.value?reviewLecture(original.value):undefined)
const sample=['# Раздел','- Первый тезис','- Второй тезис',...Object.entries(formats).map(([key,f])=>['```'+key,f.example,'```'].join('\n'))].join('\n')
function repair(){
  const raw=draft.value
  const fixed=reviewLecture(raw)
  if(!fixed.changes)return
  originals.value[mode.value]=raw
  answers.value[mode.value]=fixed.text
  editing.value[mode.value]=false
}
function readyForNotes(){
  const lecture=result.value.lecture
  if(!lecture)return
  if(lecture.blocks.length&&!confirm('В конспект перейдёт только текст. Чтобы сохранить схемы и другие объекты, выберите «Вставить лекцию». Продолжить?'))return
  emit('notes',lecture.blocks.length?lecture.text:draft.value)
}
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
  answers.value={};bills.value={};originals.value={};editing.value={};external.value=false;generatedTopic.value='';partial.value='';ready.value=undefined;post.value=false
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
  if(tab==='generate'){if(cloud)checkServer();else external.value=true}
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
  issue.value='Запрос остановлен. Можно изменить задание и повторить.'
}
async function request(){
  if(!ready.value||busy.value||answer.value!==undefined||!input.value.trim()||tooLarge(input.value))return
  const tab=mode.value
  if(tab==='speech'&&(decoding.value||recording.value))return
  const controller=pending=new AbortController()
  const timeout=setTimeout(()=>controller.abort(),90000)
  busy.value=true;issue.value='';partial.value='';elapsed.value=0
  const start=Date.now()
  const timer=setInterval(()=>{if(pending===controller)elapsed.value=Math.floor((Date.now()-start)/1000)},500)
  try{
    const reply=await ask(input.value,tab==='generate'?'generate':'summary',controller.signal,fetch,text=>{if(pending===controller)partial.value=text})
    if(pending!==controller)return
    const fixed=reviewLecture(reply.text)
    originals.value[tab]=fixed.changes?reply.text:undefined
    answers.value[tab]=fixed.text;bills.value[tab]=reply.cost;editing.value[tab]=false
    if(tab==='generate')generatedTopic.value=topic.value
    await nextTick()
    const field=modal.value?.querySelector<HTMLTextAreaElement>('.answer')
    field?.focus({preventScroll:true})
    field?.setSelectionRange(0,0)
    if(field)field.scrollTop=0
    if(modal.value)modal.value.scrollTop=0
  }catch(e){
    if(pending===controller)issue.value=controller.signal.aborted?'Время ожидания истекло.':(e as Error).message
  }finally{
    clearInterval(timer);clearTimeout(timeout)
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
  try{await navigator.clipboard.writeText(instructions.value);notice.value='Запрос скопирован. Вставьте его в чат с ИИ, затем скопируйте ответ сюда.'}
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
    <header class="welcome-head"><h2 id="lecture-title">{{cloud?'ИИ-возможности':'Материал лекции'}}</h2><button class="dismiss" aria-label="Закрыть ИИ-возможности" @click="close()">×</button></header>
    <div class="lecture-tabs" role="group" aria-label="Выберите задачу">
      <button v-for="(label,tab) in modes" :key="tab" :aria-pressed="mode===tab" :disabled="busy||recording" @click="select(tab)">{{ label }}</button>
    </div>
    <template v-if="answer===undefined">
      <div v-if="mode==='text'">
        <label class="field">Текст лекции<textarea v-model="source" :readonly="busy" rows="8" placeholder="Вставьте готовый текст или ответ из чата…"/></label>
        <p>Можно вставить обычный текст или ответ из чата. Студия оформит его на устройстве.</p>
        <details><summary>Как оформить заголовки, списки и рисунки</summary>
          <p>Начните заголовок с # и пробела, пункт списка с дефиса и пробела. Схему, дробь или график вставьте целиком вместе с тройными обратными кавычками.</p>
          <pre>{{sample}}</pre>
        </details>
        <div class="routes">
          <strong>Пока есть только тема?</strong>
          <button v-if="cloud" :disabled="busy" @click="external=false;editing.generate=true;select('generate')">Создать лекцию здесь <span aria-hidden="true">→</span></button>
          <button :disabled="busy" @click="external=true;editing.generate=true;select('generate')">Взять запрос для другого чата <span aria-hidden="true">→</span></button>
        </div>
      </div>
      <div v-else-if="mode==='generate'">
        <div v-if="cloud" class="choice" role="group" aria-label="Где создать лекцию">
          <button :disabled="busy" :aria-pressed="!external" @click="external=false">Здесь, в Plottery</button>
          <button :disabled="busy" :aria-pressed="external" @click="external=true">В другом чате с ИИ</button>
        </div>
        <label class="field">Тема лекции<textarea v-model="topic" :readonly="busy" rows="3" placeholder="Например, мышцы плеча и их функции. Кратко, со схемой."/></label>
      </div>
    </template>
    <iframe v-if="mountedAudio" v-show="mode==='speech'&&answer===undefined" :inert="busy" ref="frame"
      title="Локальное распознавание речи" src="./speech/index.html" allow="microphone" :style="{height:audioHeight+'px'}"/>
    <template v-if="answer===undefined">
      <button v-if="editing[mode]&&answers[mode]!==undefined" class="link-btn" :disabled="busy" @click="editing[mode]=false">Показать прошлый результат</button>
      <template v-if="cloud&&(mode==='generate'?!external:(input.trim()&&(mode!=='speech'||!decoding&&!recording)))">
        <button v-if="mode!=='generate'" class="toggle" :aria-expanded="post" :disabled="busy" @click="post=!post; if(post)checkServer()">
          {{ mode==='speech'?'Обработка расшифровки с ИИ':'Собрать конспект с ИИ' }}<span aria-hidden="true">{{post?'−':'+'}}</span>
        </button>
        <div v-if="mode==='generate'||post" class="cloud">
          <strong>{{mode==='generate'?'Генерация по теме':'Краткий конспект'}} · DeepSeek Flash</strong>
          <p v-if="ready===false">Сервер ИИ пока не подключён. {{mode==='generate'?'Выберите «В другом чате с ИИ» и скопируйте запрос.':'Можно вставить исходный текст.'}}</p>
          <p v-else-if="ready===undefined">Проверяем доступность сервера…</p>
          <template v-else>
            <p>Через сервер Plottery в OpenRouter уйдёт только {{mode==='generate'?'тема':'текст из поля выше'}}. Уберите личные данные. Проверьте ответ перед вставкой.</p>
            <p v-if="tooLarge(input)" role="alert">Сократите текст до 96 КБ.</p>
            <div v-if="busy" class="stream">
              <progress aria-label="Генерация лекции"/>
              <div role="status">{{partial?'Получено символов · '+partial.length:'Ждём ответ OpenRouter'}} · {{elapsed}} с</div>
              <pre v-if="partial">{{partial.slice(-260)}}</pre>
              <button class="quiet" @click="cancel">Остановить запрос</button>
            </div>
            <button v-else :class="mode==='generate'?'primary':'quiet'" :disabled="!input.trim()||tooLarge(input)" @click="request">{{mode==='generate'?'Сгенерировать лекцию':'Отправить текст и собрать конспект'}}</button>
          </template>
          <p v-if="issue" role="alert">{{issue}}</p>
        </div>
      </template>
      <div v-if="mode==='generate'&&external" class="external">
        <strong>Для ChatGPT, Claude и других чатов</strong>
        <p>Промпт — это задание для ИИ. Мы соединим вашу тему с правилами оформления лекции. Студия ничего не отправит.</p>
        <ol><li>Укажите тему выше и скопируйте запрос.</li><li>Откройте привычный чат, вставьте запрос и отправьте.</li><li>Скопируйте ответ целиком и вернитесь сюда.</li></ol>
        <div class="actions"><button class="primary" :disabled="!topic.trim()" @click="copy">Скопировать запрос</button><button class="quiet" @click="editing.text=true;select('text')">Вставить ответ во вкладке «Текст»</button></div>
        <details><summary>Посмотреть запрос</summary><textarea ref="promptField" aria-label="Промпт" readonly :value="instructions" rows="6"/></details>
        <p v-if="notice" role="status">{{notice}}</p>
      </div>
    </template>
    <template v-else>
      <p v-if="mode==='generate'" class="topic">{{generatedTopic}}</p>
      <details v-if="original&&recovery?.changes" class="repaired">
        <summary>{{recovery.asText?'Часть вставок заменена текстом':'Формат вставок адаптирован для листа'}} · Сверить с оригиналом</summary>
        <pre>{{original}}</pre>
      </details>
      <label class="field">Проверьте результат перед вставкой<textarea class="answer" rows="9" v-model="answers[mode]"/></label>
      <div class="actions">
        <button class="link-btn" @click="editing[mode]=true;post=false">{{mode==='generate'?'Изменить тему':mode==='speech'?'К расшифровке':'К исходному тексту'}}</button>
        <small v-if="bills[mode]!=null">Расход сервера · ${{bills[mode]?.toFixed(6)}}</small>
      </div>
    </template>
    <footer v-if="!busy&&draft.trim()">
      <button v-if="result.error" class="quiet" @click="repair">Адаптировать вставки</button>
      <p v-if="result.error" class="output-error" role="alert">{{result.error}}</p>
      <p v-else-if="draft">Символов {{result.lecture?.text.length}} · Вставок {{result.lecture?.blocks.length}}</p>
      <div class="actions">
        <button class="quiet" :disabled="!canInsert||!!result.error" @click="readyForNotes">Подогнать по страницам</button>
        <button class="primary" :disabled="!canInsert||!!result.error" @click="insert(result.lecture)">{{mode==='speech'&&answer===undefined?'Вставить расшифровку':'Вставить лекцию'}}</button>
        <button v-if="result.error||(answer===undefined&&(result.lecture?.text!==draft||result.lecture?.blocks.length))" class="link-btn" :disabled="!canInsert" @click="insert({text:draft,blocks:[]})">Как обычный текст</button>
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
.lecture footer{display:grid;grid-template-columns:minmax(0,1fr);gap:10px}
.lecture footer p{margin:0}
.lecture footer .actions{justify-content:flex-end;gap:8px}
.lecture footer .primary{order:2}
.lecture footer .link-btn{order:-1;margin-right:auto}
.routes{display:grid;gap:5px;border-top:1px solid var(--line);margin-top:15px;padding-top:13px;font-size:.87rem}
.routes button{display:flex;align-items:center;justify-content:space-between;background:var(--bg);color:var(--accent);padding:9px 12px;text-align:left;border-radius:8px;font-weight:600}
.routes button:hover{background:var(--tint)}
.choice{display:flex;gap:16px;margin-bottom:16px}
.choice button{color:var(--muted);padding:3px 0 6px;border-bottom:2px solid transparent}
.choice [aria-pressed=true]{color:var(--accent);border-color:currentColor;font-weight:600}
.lecture pre,.lecture .topic{white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto;background:var(--bg);border-radius:10px;padding:10px 12px;margin:0 0 12px}
.lecture .topic{max-height:66px}
.stream{margin-top:12px}
.stream progress{width:100%;accent-color:var(--accent)}
.stream pre{padding:0;margin:8px 0;max-height:130px;font:inherit}
.lecture .repaired{margin-bottom:14px}
.external .actions{justify-content:flex-start}
@media(max-width:600px){.external .actions{display:grid}.external .actions button{white-space:normal}}
.external ol{font-size:.87rem;padding-left:22px}
.lecture summary{color:var(--accent);font-weight:600;margin-bottom:8px}
@media(max-width:600px){.lecture footer .actions{display:grid;grid-template-columns:1fr}.lecture footer .primary{order:-2}.lecture footer .link-btn{order:3;margin:auto}.choice{font-size:.86rem}}
details{font-size:.87rem;color:var(--muted);margin-top:8px}
summary{cursor:pointer}
@media(max-width:480px){.lecture-tabs button{font-size:.8rem}.lecture{padding:14px}.lecture-tabs{margin:14px 0}.lecture h2{font-size:1.15rem}}
</style>
