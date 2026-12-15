<script setup lang="ts">
import {ref,shallowRef,computed,onMounted,onBeforeUnmount,watch,nextTick,watchEffect} from 'vue'
import {useStudio} from '../data/store'
import type {LetterDocument,DocumentBlock} from '../data/model'
import type {RenderHand} from '../handwriting/engine'
import {typeset,makePage} from '../rendering/pages'
import PrintEstimate from '../plotter/PrintEstimate.vue'
import Icon from '../components/Icon.vue'
import {readFile,type Reader} from './document/reader'
import {readWhole,type Material} from './document/whole'
import type {Fragment} from './document/fragments'
import {fingerprint,saveCopy} from './document/shelf'
import {planNotes,fitNotes,parseNotes,type Options} from './notes'

export interface Origin {name:string;text?:string;reader?:Reader;fileId?:string;queue?:Fragment[];audio?:boolean}
const props=defineProps<{origin:Origin;hand:RenderHand;save:(doc:LetterDocument)=>Promise<void>}>()
const emit=defineEmits<{close:[];audio:[]}>()
const store=useStudio(),base=store.state.document
const modal=ref<HTMLDialogElement>(),file=ref<HTMLInputElement>(),page=ref<HTMLElement>()
const source=ref(props.origin.text??''),name=ref(props.origin.name),title=ref('')
const material=shallowRef<Material>(),pictures=ref<number[]>([]),wrap=ref(true)
const step=ref(0),active=ref(0),busy=ref(''),error=ref(''),notice=ref(''),saving=ref(false)
const options=ref<Options>({keepLists:true,definitions:true,terms:'',style:'structured'})
const limit=ref(6),ratio=ref(.55),draft=ref(''),confirmed=ref(false)
const steps=['Материал','Настройки','Проверка']
const target=computed(()=>Math.max(1,Math.min(100,Math.floor(Number(limit.value)||1))))
const ready=ref(false),wide=ref(false),generated=ref('')
let job:AbortController|undefined
onMounted(()=>{
  modal.value?.showModal()
  if(props.origin.reader)void collect(props.origin.reader)
  else if(source.value.trim())step.value=1
})
onBeforeUnmount(()=>job?.abort())
function cancel(){
  if(saving.value)return
  if(job){job.abort();return}
  if(ready.value&&draft.value!==generated.value&&!confirm('Закрыть без сохранения исправленного конспекта?'))return
  emit('close')
}
function change(n:number){
  if(busy.value||saving.value)return
  step.value=n;error.value='';active.value=0
  nextTick(()=>{if(modal.value)modal.value.scrollTop=0})
}
async function collect(input:File|Reader){
  const current=job=new AbortController()
  const signal=current.signal
  error.value='';notice.value='';busy.value='Открываем документ…'
  let own:Reader|undefined
  try{
    const fresh=input instanceof File
    let id=props.origin.fileId
    const label=fresh?input.name:props.origin.name
    if(fresh){
      const buffer=await input.arrayBuffer()
      signal.throwIfAborted()
      id=await fingerprint(buffer)
      own=await readFile(label,buffer)
      signal.throwIfAborted()
      try{await saveCopy({id,name:label,count:own.count,updated:Date.now()},input)}
      catch{notice.value='Не удалось сохранить копию файла. Исходник останется на вашем устройстве.'}
    }
    const data=await readWhole(fresh?own!:input,label,id,signal,(n,total)=>{
      busy.value='Читаем страницы · '+n+' из '+total
    },fresh?[]:props.origin.queue)
    material.value=data;source.value=data.text;name.value=label;title.value=label.replace(/\.(pdf|docx)$/i,'')
    pictures.value=!fresh&&props.origin.queue?.some(p=>p.drawing)?data.images.map((_,i)=>i):[]
    ready.value=false
    step.value=1
  }catch(e){if(!signal.aborted)error.value=(e as Error).message}
  finally{own?.close();job=undefined;busy.value=''}
}
function pickFile(){
  const input=file.value!
  const f=input.files?.[0]
  input.value=''
  if(f)void collect(f)
}
function documentFor(value:string):LetterDocument{
  const {text,paragraphStyles}=parseNotes(value)
  const lines=text.split('\n').filter(s=>s.trim()).length
  const images=material.value?.images.filter((_,i)=>pictures.value.includes(i))??[]
  const pageCount=(material.value?.sources.length??0)+(material.value?.skipped.length??0)
  const blocks:DocumentBlock[]=images.map(({drawing,source},i)=>({
    kind:'sketch',id:'illustration-'+i,after:Math.min(lines,Math.round(lines*(source.page-.5)/Math.max(1,pageCount))),
    drawing:drawing!,autoWrap:wrap.value
  }))
  const sources=[...material.value?.sources??[],...images.map(i=>i.source)]
  return {...base,title:title.value.trim()||'Конспект',text,paragraphStyles,blocks,alignments:undefined,marks:undefined,sources}
}
const measure=(value:string)=>typeset(documentFor(value),props.hand,store.state.user.bed)
async function build(){
  if(!source.value.trim()||job)return
  if(ready.value&&draft.value!==generated.value&&!confirm('Собрать заново? Ручные правки заменятся.'))return
  const current=job=new AbortController()
  error.value='';busy.value='Выбираем ключевые предложения…'
  try{
    await new Promise(resolve=>setTimeout(resolve,20))
    current.signal.throwIfAborted()
    const plan=planNotes(source.value,options.value)
    const result=await fitNotes(plan,ratio.value,target.value,s=>measure(s).count,current.signal,n=>{
      busy.value='Проверяем раскладку · проход '+n
    })
    generated.value=result;draft.value=result;ready.value=true;step.value=2;active.value=0
    if(modal.value)modal.value.scrollTop=0
  }catch(e){if(!current.signal.aborted)error.value=(e as Error).message}
  finally{job=undefined;busy.value=''}
}
const preview=shallowRef<ReturnType<typeof typeset>>()
let timer:ReturnType<typeof setTimeout>
watch([draft,step],()=>{
  clearTimeout(timer)
  confirmed.value=false;preview.value=undefined
  if(step.value!==2||!draft.value.trim())return
  timer=setTimeout(()=>{
    try{
      preview.value=measure(draft.value)
      active.value=Math.min(active.value,preview.value.count-1)
    }catch{error.value='Не удалось показать результат. Сократите текст.'}
  },160)
},{immediate:true})
onBeforeUnmount(()=>clearTimeout(timer))
watchEffect(()=>{
  const host=page.value,pages=preview.value,i=active.value
  if(host&&pages&&i<pages.count)host.replaceChildren(makePage(pages,i,pages.paper(i),'write',store.state.user.theme,true))
},{flush:'post'})
const overflow=computed(()=>!!preview.value&&preview.value.count>target.value)
async function save(){
  if(saving.value||!preview.value||!draft.value.trim()||(overflow.value&&!confirmed.value))return
  saving.value=true;error.value=''
  try{
    const doc=documentFor(draft.value)
    doc.blocks.forEach(b=>b.id=crypto.randomUUID())
    await props.save(doc)
  }catch{error.value='Не удалось сохранить конспект. Проверьте свободное место. Текст доступен для копирования.'}
  finally{saving.value=false}
}
</script>

<template>
  <dialog ref="modal" class="notes" aria-labelledby="notes-heading" @cancel.prevent="cancel">
    <header><h2 id="notes-heading"><Icon name="page"/>Умный конспект</h2>
      <button class="icon-button" aria-label="Закрыть конспект" :disabled="saving" @click="cancel">×</button></header>
    <div class="steps" role="group" aria-label="Шаги конспекта">
      <button v-for="(s,i) in steps" :key="i" :aria-current="step===i?'step':undefined" :class="{done:i<step}" :disabled="i>step||!!busy||saving" @click="change(i)"><b>{{i<step?'✓':i+1}}</b>{{s}}</button>
    </div>
    <div v-if="busy" class="busy" role="status"><progress/>{{busy}}<button class="quiet" @click="cancel">Остановить</button></div>
    <template v-else-if="step===0">
      <div class="inputs">
        <button class="tile" @click="file?.click()"><Icon name="pages"/><strong>PDF или Word</strong><small>Все страницы с текстом</small></button>
        <button v-if="!origin.reader&&!origin.audio" class="tile" @click="emit('audio')"><Icon name="mic"/><strong>Речь в текст</strong><small>Файл или микрофон</small></button>
        <button v-if="base.text.trim()" class="tile" @click="source=base.text;name=base.title||'Текущий лист';material=undefined;pictures=[];title=''"><Icon name="pen"/><strong>С листа</strong><small>Взять весь текст</small></button>
      </div>
      <input hidden type="file" ref="file" accept=".pdf,.docx" @change="pickFile">
      <label class="field">{{name||'Исходный текст'}}<textarea v-model="source" rows="8" placeholder="Вставьте лекцию или готовую расшифровку…"/></label>
      <p>Выберите материал и задайте объём. Получится отдельная работа с вашим почерком. Обработка на устройстве. Для отсканированных страниц выберите «PDF и Word» → «Скан в текст».</p>
    </template>
    <div v-else-if="step===1" class="split">
      <section>
        <strong>{{name||'Исходный текст'}} · {{source.length.toLocaleString('ru')}} зн.</strong>
        <label class="field">Объём в страницах<input v-model.number="limit" type="number" min="1" max="100" step="1"></label>
        <p>Проверим по вашему почерку и бумаге. Короткий текст не растягиваем.</p>
        <label class="field">Сколько оставить<select v-model="ratio">
          <option :value=".28">Кратко · около трети</option><option :value=".55">Основное · около половины</option><option :value="1">Подробно · до лимита страниц</option>
        </select></label>
        <label class="field">Оформление<select v-model="options.style"><option value="structured">Разделы и абзацы</option><option value="bullets">Список тезисов</option><option value="plain">Обычный текст</option></select></label>
      </section>
      <section>
        <strong>Что сохранить</strong>
        <label class="check"><input type="checkbox" v-model="options.definitions">Определения</label>
        <label class="check"><input type="checkbox" v-model="options.keepLists">Списки и классификации</label>
        <label class="field">Важные слова через запятую<input v-model="options.terms" placeholder="Например, актин, миозин"></label>
        <p>Выбираем целые предложения по признакам и совпадениям слов. Проверьте термины, числа и отрицания.</p>
        <p v-if="material?.skipped.length" role="alert">Нет текста на страницах {{material.skipped.join(', ')}}. Они пропущены.</p>
      </section>
    </div>
    <template v-else>
      <div class="split result">
        <section>
          <label class="field">Название<input v-model="title" placeholder="Конспект" maxlength="100"></label>
          <label class="field">Текст конспекта<textarea rows="13" v-model="draft" :readonly="saving"/></label>
          <p>Для заголовка поставьте # и пробел в начале строки. При новой сборке ручные правки заменятся.</p>
          <details><summary>Сверить с исходником</summary><p class="source">{{source}}</p></details>
        </section>
        <section v-if="preview">
          <div class="pager">
            <button class="quiet" aria-label="Предыдущий лист конспекта" :disabled="!active" @click="active--">←</button>
            <strong>Страница {{active+1}} из {{preview.count}}</strong>
            <button class="quiet" aria-label="Следующий лист конспекта" :disabled="active+1>=preview.count" @click="active++">→</button>
          </div>
          <button class="result-page" :class="{wide:wide}" :aria-pressed="wide" aria-label="Увеличить страницу конспекта" @click="wide=!wide"><span ref="page"></span></button>
          <PrintEstimate v-if="!preview.issues.length&&!preview.absent.length" :pages="preview" :index="active"/>
          <p v-else role="alert">Проверьте начертания и вставки до печати. {{preview.absent.join(' ')}} {{preview.issues.join(' ')}}</p>
        </section>
        <p v-else>{{draft.trim()?'Пересчитываем страницы…':'Добавьте текст.'}}</p>
      </div>
      <label v-if="overflow" class="check caution"><input type="checkbox" v-model="confirmed">Получилось {{preview?.count}} стр. при цели {{target}}. Сохранить с превышением</label>
    </template>
    <section v-if="!busy&&step===1&&material?.images.length">
      <strong>Иллюстрации · выбрано {{pictures.length}}</strong>
      <div class="images"><label v-for="(item,i) in material.images" :key="i"><img :src="item.source.image" alt=""><span><input type="checkbox" v-model="pictures" :value="i"> Стр. {{item.source.page}}</span></label></div>
      <label class="check"><input type="checkbox" v-model="wrap">Разместить рядом с текстом</label>
    </section>
    <p v-if="step===1&&material?.extra">Ещё {{material.extra}} изображений можно выбрать вручную в «PDF и Word».</p>
    <p v-if="notice">{{notice}}</p>
    <p v-if="error" role="alert">{{error}}</p>
    <footer v-if="!busy">
      <button v-if="step" class="quiet" :disabled="saving" @click="change(step-1)">Назад</button>
      <button v-if="step===0" class="primary" :disabled="!source.trim()" @click="change(1)">Настроить конспект</button>
      <button v-if="step===1&&ready" class="quiet" @click="change(2)">К правкам</button>
      <button v-if="step===1" class="primary" :disabled="!source.trim()||limit!==target" @click="build">{{ready?'Собрать заново':'Собрать конспект'}}</button>
      <button v-if="step===2" class="primary" :disabled="saving||!preview||!draft.trim()||(overflow&&!confirmed)" @click="save">{{saving?'Сохраняем…':'Создать отдельный документ'}}</button>
    </footer>
  </dialog>
</template>

<style scoped>
.notes{width:min(880px,95vw);max-height:93dvh;border-radius:18px;border:1px solid var(--line);background:var(--surface);color:var(--text);padding:clamp(14px,3vw,26px);overflow:auto;overscroll-behavior:contain}
.notes::backdrop{background:#10252e80}
.notes[open],section{display:grid;gap:14px;grid-template-columns:minmax(0,1fr);align-content:start}
header,footer,.pager,.steps button,.inputs,.busy{display:flex;gap:10px;align-items:center}
header,.pager{justify-content:space-between}
.steps,.split{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.steps button{justify-content:center;padding:10px 3px;font-size:.87rem;color:var(--muted);background:var(--bg);border-radius:9px}
.steps b{font-size:.78rem}
.steps [aria-current]{color:var(--btn-text);background:var(--btn);font-weight:600}
.steps .done{color:var(--accent);background:var(--tint)}
.steps button:disabled{opacity:.57;cursor:not-allowed}
.split{grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(14px,3vw,30px);margin-top:6px}
strong,.field{overflow-wrap:anywhere;font-size:.94rem}
label.field{display:grid;gap:6px;margin:0}
.notes .check{margin:0}
.notes input:not([type=checkbox]),textarea,select{padding:9px 12px;width:100%;font-weight:400;font-size:.92rem}
textarea{resize:vertical}
.inputs{align-items:stretch}
.tile{align-content:start;flex:1;padding:18px 8px;border:1px solid var(--line);border-radius:12px;display:grid;justify-items:center;gap:4px}
.tile:hover{background:var(--tint)}
.tile .icon{width:24px;height:24px;color:var(--accent);margin-bottom:5px}
p,small,summary{color:var(--muted);font-size:.86rem;overflow-wrap:anywhere}
p{margin:0}
summary{cursor:pointer;color:var(--accent)}
.source{white-space:pre-wrap;max-height:200px;overflow:auto}
.result-page{padding:0;overflow:auto;max-height:47dvh;cursor:zoom-in;border:1px solid var(--line);background:#fff;border-radius:6px}
.result-page :deep(svg){display:block;width:100%;height:clamp(210px,39dvh,460px)}
.result-page.wide{cursor:zoom-out}
.result-page.wide :deep(svg){width:160%;height:auto}
.busy{flex-wrap:wrap;justify-content:center;min-height:170px}
progress{accent-color:var(--accent)}
.images{display:flex;gap:8px;overflow:auto}
.images label{padding:6px;border:1px solid var(--line);border-radius:8px;cursor:pointer;font-size:.86rem}
.images img{display:block;width:110px;height:74px;object-fit:contain}
[role=alert],.caution{background:#e78a3722;color:var(--text);padding:10px;border-radius:9px}
footer{justify-content:flex-end;border-top:1px solid var(--line);padding-top:14px;flex-wrap:wrap}
@media(max-width:650px){
  .split{grid-template-columns:minmax(0,1fr)}
  .steps button{font-size:.76rem;gap:4px;flex-wrap:wrap}
  .inputs{display:grid;grid-template-columns:1fr 1fr}
  .tile{padding:10px 4px}
  .tile:last-child:nth-child(odd){grid-column:1/-1}
  footer button{flex:1 1 auto}
}
</style>
