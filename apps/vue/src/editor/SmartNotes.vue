<script setup lang="ts">
import {ref,shallowRef,computed,onMounted,onBeforeUnmount,watch,nextTick,watchEffect} from 'vue'
import {useStudio} from '../data/store'
import type {LetterDocument,DocumentBlock} from '../data/model'
import type {RenderHand} from '../handwriting/engine'
import {typeset,makePage} from '../rendering/pages'
import PrintEstimate from '../plotter/PrintEstimate.vue'
import Icon from '../components/Icon.vue'
import {readFile,type Reader} from './document/reader'
import {readBatch} from './document/batch'
import {readWhole,type Material} from './document/whole'
import type {Fragment} from './document/fragments'
import {fingerprint,saveCopy} from './document/shelf'
import {planSections,fitNotes,joinSections,type Options} from './notes'

export type NotesDestination='insert'|'new'|'print'
export interface Origin {name:string;files?:File[];full?:boolean;text?:string;reader?:Reader;fileId?:string;queue?:Fragment[];audio?:boolean}
const props=defineProps<{origin:Origin;hand:RenderHand;atCaret:boolean;canPrint:boolean;save:(doc:LetterDocument,destination:NotesDestination)=>Promise<void>}>()
const emit=defineEmits<{close:[];audio:[]}>()
const store=useStudio(),base=store.state.document
const modal=ref<HTMLDialogElement>(),file=ref<HTMLInputElement>(),page=ref<HTMLElement>()
const source=ref(props.origin.text??''),name=ref(props.origin.name),title=ref('')
const material=shallowRef<Material>(),pictures=ref<number[]>([]),wrap=ref(true)
const step=ref(0),active=ref(0),busy=ref(''),error=ref(''),notice=ref(''),saving=ref(false)
const options=ref<Options>({keepLists:true,definitions:true,terms:'',style:'structured'})
const limit=ref(6),draft=ref<string[]>([]),confirmed=ref(false)
const separatePages=ref(false),fileTexts=shallowRef<string[]>([])
const sections=computed(()=>separatePages.value&&fileTexts.value.length>1?fileTexts.value:[source.value])
const complete=computed(()=>draft.value.length>0&&draft.value.every(part=>part.trim()))
const batch=ref<File[]>([...props.origin.files??[]])
const full=ref(!!props.origin.full)
const direct=ref(!!props.origin.full)
const steps=['Материал','Настройки','Проверка']
const target=computed(()=>Math.max(1,Math.min(100,Math.floor(Number(limit.value)||1))))
const ready=ref(false),wide=ref(false),generated=shallowRef<string[]>([])
const modified=computed(()=>draft.value.some((text,i)=>text!==generated.value[i]))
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
  if(ready.value&&modified.value&&!confirm('Закрыть без сохранения исправленного конспекта?'))return
  emit('close')
}
function change(n:number){
  if(saving.value)return
  if((n===0||full.value&&n===1)&&ready.value&&modified.value&&!confirm('Вернуться к материалу и сбросить правки?'))return
  if(n===0||full.value&&n===1){
    ready.value=false;full.value=false
    if(n===0)notice.value=''
  }
  if(n===0&&batch.value.length){
    fileTexts.value=[]
    source.value=name.value=title.value=''
    material.value=undefined
    pictures.value=[]
  }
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
    },fresh?[]:props.origin.queue,full.value)
    material.value=data;source.value=data.text;name.value=label;title.value=label.replace(/\.(pdf|docx)$/i,'')
    pictures.value=!fresh&&props.origin.queue?.some(p=>p.drawing)?data.images.map((_,i)=>i):[]
    if(full.value)reviewFull()
    else {ready.value=false;step.value=1}
  }catch(e){
    if(!signal.aborted)error.value=(e as Error).message
    full.value=direct.value=false
  }finally{own?.close();job=undefined;busy.value=''}
}
function pickFile(){
  const input=file.value!
  const files=Array.from(input.files??[])
  input.value=''
  if(!files.length)return
  if(files.length===1&&!batch.value.length)void collect(files[0])
  else {notice.value=error.value='';batch.value.push(...files)}
}
function moveFile(i:number,by:number){
  const [item]=batch.value.splice(i,1)
  batch.value.splice(i+by,0,item)
}
function reviewFull(){
  full.value=true
  generated.value=sections.value
  draft.value=[...sections.value]
  ready.value=true
  change(2)
}
async function collectBatch(whole:boolean){
  if(job||!batch.value.length)return
  const current=job=new AbortController()
  error.value=notice.value=''
  try{
    const data=await readBatch([...batch.value],current.signal,message=>busy.value=message)
    current.signal.throwIfAborted()
    fileTexts.value=data.texts
    material.value=data.result
    source.value=data.result.text
    pictures.value=[]
    notice.value=data.notice
    name.value=batch.value.map(f=>f.name).join(' · ')
    title.value=data.result.name.replace(/\.(pdf|docx)$/i,'')+(batch.value.length>1?' и ещё '+(batch.value.length-1):'')
    ready.value=false
    if(whole)reviewFull()
    else change(1)
  }catch(e){if(!current.signal.aborted)error.value=(e as Error).message}
  finally{job=undefined;busy.value=''}
}
function documentFor(value:string[]):LetterDocument{
  const {text,paragraphStyles}=joinSections(value,full.value)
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
const measure=(value:string[])=>typeset(documentFor(value),props.hand,store.state.user.bed)
async function build(){
  if(!source.value.trim()||job)return
  if(ready.value&&modified.value&&!confirm('Собрать заново? Ручные правки заменятся.'))return
  const current=job=new AbortController()
  error.value='';busy.value='Выбираем ключевые предложения…'
  try{
    await new Promise(resolve=>setTimeout(resolve,20))
    current.signal.throwIfAborted()
    const plan=planSections(sections.value,options.value)
    const result=await fitNotes(plan,target.value,s=>measure(s).count,current.signal,n=>{
      busy.value='Проверяем раскладку · проход '+n
    })
    generated.value=result;draft.value=[...result];ready.value=true;step.value=2;active.value=0
    if(modal.value)modal.value.scrollTop=0
  }catch(e){if(!current.signal.aborted)error.value=(e as Error).message}
  finally{job=undefined;busy.value=''}
}
const preview=shallowRef<ReturnType<typeof typeset>>()
let timer:ReturnType<typeof setTimeout>
watch([draft,step],()=>{
  clearTimeout(timer)
  confirmed.value=false;preview.value=undefined
  if(step.value!==2||!complete.value)return
  timer=setTimeout(()=>{
    try{
      preview.value=measure(draft.value)
      active.value=Math.min(active.value,preview.value.count-1)
    }catch{error.value='Не удалось показать результат. Сократите текст.'}
  },160)
},{immediate:true,deep:true})
onBeforeUnmount(()=>clearTimeout(timer))
watchEffect(()=>{
  const host=page.value,pages=preview.value,i=active.value
  if(host&&pages&&i<pages.count)host.replaceChildren(makePage(pages,i,pages.paper(i),'write',store.state.user.theme,true))
},{flush:'post'})
const overflow=computed(()=>!full.value&&!!preview.value&&preview.value.count>target.value)
const cannotSave=computed(()=>saving.value||!preview.value||!complete.value||(overflow.value&&!confirmed.value))
async function save(destination:NotesDestination){
  if(cannotSave.value)return
  saving.value=true;error.value=''
  try{
    const doc=documentFor(draft.value)
    doc.blocks.forEach(b=>b.id=crypto.randomUUID())
    await props.save(doc,destination)
  }catch{error.value='Не удалось сохранить конспект. Проверьте свободное место. Текст доступен для копирования.'}
  finally{saving.value=false}
}
</script>

<template>
  <dialog ref="modal" class="notes" aria-labelledby="notes-heading" @cancel.prevent="cancel">
    <header><h2 id="notes-heading"><Icon name="page"/>{{full?'Весь текст':batch.length&&step===0?'Порядок файлов':'Умный конспект'}}</h2>
      <button class="icon-button" aria-label="Закрыть конспект" :disabled="saving" @click="cancel">×</button></header>
    <div v-if="!full" class="steps" role="group" aria-label="Шаги конспекта">
      <button v-for="(s,i) in steps" :key="i" :aria-current="step===i?'step':undefined" :class="{done:i<step}" :disabled="i>step||!!busy||saving" @click="change(i)"><b>{{i<step?'✓':i+1}}</b>{{s}}</button>
    </div>
    <div v-if="busy" class="busy" role="status"><progress/>{{busy}}<button class="quiet" @click="cancel">Остановить</button></div>
    <template v-else-if="step===0">
      <input hidden type="file" ref="file" multiple accept=".pdf,.docx" @change="pickFile">
      <template v-if="batch.length">
        <p>Соберём текст из PDF и DOCX в одну работу. Для печати выберите «Собрать весь текст». Рисунки и сканы можно добавить отдельно через «PDF и Word».</p>
        <label class="check"><input type="checkbox" v-model="separatePages" :disabled="batch.length<2">Каждый документ с новой страницы</label>
        <ol class="batch">
          <li v-for="(item,i) in batch" :key="i">
            <span>{{i+1}}. {{item.name}}</span>
            <button class="quiet" :disabled="!i" :aria-label="'Выше · '+item.name" @click="moveFile(i,-1)">↑</button>
            <button class="quiet" :disabled="i===batch.length-1" :aria-label="'Ниже · '+item.name" @click="moveFile(i,1)">↓</button>
            <button class="quiet" :aria-label="'Убрать · '+item.name" @click="batch.splice(i,1)">×</button>
          </li>
        </ol>
        <div class="batch-actions">
          <button class="quiet" @click="file?.click()">Добавить файлы</button>
          <button class="quiet" :disabled="batch.length<2" @click="batch.sort((a,b)=>a.name.localeCompare(b.name,'ru',{numeric:true}))">По имени</button>
        </div>
      </template>
      <template v-else>
      <div class="inputs">
        <button class="tile" @click="file?.click()"><Icon name="pages"/><strong>PDF или Word</strong><small>Один или несколько файлов</small></button>
        <button v-if="!origin.reader&&!origin.audio" class="tile" @click="emit('audio')"><Icon name="mic"/><strong>Речь в текст</strong><small>Файл или микрофон</small></button>
        <button v-if="base.text.trim()" class="tile" @click="source=base.text;name=base.title||'Текущий лист';material=undefined;pictures=[];title=''"><Icon name="pen"/><strong>С листа</strong><small>Взять весь текст</small></button>
      </div>

      <label class="field">{{name||'Исходный текст'}}<textarea v-model="source" rows="8" placeholder="Вставьте лекцию или готовую расшифровку…"/></label>
      <p>Выберите материал и задайте объём. Можно вставить результат в текущую работу или создать отдельную. Обработка на устройстве. Для отсканированных страниц выберите «PDF и Word» → «Скан в текст».</p>
      </template>
    </template>
    <div v-else-if="step===1" class="split">
      <section>
        <strong>{{name||'Исходный текст'}} · {{source.length.toLocaleString('ru')}} зн.</strong>
        <label class="field">Максимум страниц<input v-model.number="limit" type="number" min="1" max="100" step="1"></label>
        <p>Это максимум для вашего почерка и бумаги. Если текст займёт 5 страниц при лимите 25, останутся все 5. Из длинной лекции выберем предложения, которые поместятся на листах.</p>
        <label class="field">Оформление<select v-model="options.style"><option value="structured">Разделы и абзацы</option><option value="bullets">Список тезисов</option><option value="plain">Обычный текст</option></select></label>
      </section>
      <section>
        <strong>Что сохранить</strong>
        <label class="check"><input type="checkbox" v-model="options.definitions">Определения</label>
        <label class="check"><input type="checkbox" v-model="options.keepLists">Списки и классификации</label>
        <label class="field">Важные слова через запятую<input v-model="options.terms" placeholder="Например, актин, миозин"></label>
        <p>Эти фрагменты сохранятся даже при превышении лимита. Проверьте термины, числа и отрицания.</p>
        <p v-if="material?.skipped.length" role="alert">Нет текста на страницах {{material.skipped.join(', ')}}. Они пропущены.</p>
      </section>
    </div>
    <template v-else>
      <div class="split result">
        <section>
          <label class="field">Название<input v-model="title" placeholder="Конспект" maxlength="100"></label>
          <label class="field" v-for="(_,i) in draft" :key="i">
            {{draft.length>1?(i+1)+'. '+batch[i].name:full?'Текст для вставки':'Текст конспекта'}}
            <textarea :rows="draft.length>1?5:13" v-model="draft[i]" :readonly="saving"/>
          </label>
          <p v-if="!full">Для заголовка поставьте # и пробел в начале строки. При новой сборке ручные правки заменятся.</p>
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
        <p v-else>{{complete?'Пересчитываем страницы…':'Добавьте текст в каждый документ.'}}</p>
      </div>
      <label v-if="overflow" class="check caution"><input type="checkbox" v-model="confirmed">Получилось {{preview?.count}} стр. при лимите {{target}}. Сохранить с превышением</label>
    </template>
    <section v-if="!busy&&step===1&&material?.images.length">
      <strong>Иллюстрации · выбрано {{pictures.length}}</strong>
      <div class="images"><label v-for="(item,i) in material.images" :key="i"><img :src="item.source.image" alt=""><span><input type="checkbox" v-model="pictures" :value="i"> Стр. {{item.source.page}}</span></label></div>
      <label class="check"><input type="checkbox" v-model="wrap">Разместить рядом с текстом</label>
    </section>
    <p v-if="step===1&&material?.extra">Ещё {{material.extra}} изображений можно выбрать вручную в «PDF и Word».</p>
    <p v-if="step===2&&material?.skipped.length" role="alert">Нет текста на страницах {{material.skipped.join(', ')}}. Они пропущены.</p>
    <p v-if="notice">{{notice}}</p>
    <p v-if="error" role="alert">{{error}}</p>
    <footer v-if="!busy">
      <button v-if="step" class="quiet" :disabled="saving" @click="direct?cancel():change(full&&batch.length?0:step-1)">Назад</button>
      <template v-if="step===0&&batch.length">
        <button class="quiet" @click="collectBatch(false)">Сделать конспект</button>
        <button class="primary" @click="collectBatch(true)">Собрать весь текст</button>
      </template>
      <button v-if="step===0&&!batch.length" class="primary" :disabled="!source.trim()" @click="change(1)">Настроить конспект</button>
      <button v-if="step===1&&!ready" class="quiet" :disabled="!source.trim()" @click="reviewFull">Весь текст без сокращений</button>
      <button v-if="step===1&&ready" class="quiet" @click="change(2)">К правкам</button>
      <button v-if="step===1" class="primary" :disabled="!source.trim()||limit!==target" @click="build">{{ready?'Собрать заново':'Собрать конспект'}}</button>
      <template v-if="step===2">
        <p class="destination">{{atCaret?'Вставим текст у курсора или после выделения.':'Добавим текст в конец текущего документа.'}} На листе показан только новый материал. Для печати откроем мастер с отдельным документом.</p>
        <button class="quiet" :disabled="cannotSave" @click="save('new')">Создать отдельный документ</button>
        <button class="quiet" :disabled="cannotSave||!canPrint||!!preview?.issues.length||!!preview?.absent.length" @click="save('print')">Создать и перейти к печати</button>
        <button class="primary" :disabled="cannotSave" @click="save('insert')">Вставить в текущий документ</button>
      </template>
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
.batch{padding:0;margin:0;display:grid;gap:6px}
.batch li,.batch-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.batch li{border-bottom:1px solid var(--line);padding:6px 0}
.batch span{flex:1;min-width:70px;overflow-wrap:anywhere}
.batch button{padding:7px 11px}
.destination{width:100%}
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
