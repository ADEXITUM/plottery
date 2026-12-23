<script setup lang="ts">
import {computed,ref,watch,shallowRef,onBeforeUnmount,nextTick} from 'vue'
import {fingerprint,listShelf,readCopy,saveCopy,removeCopy,saveSession,sessionFor,positionsFor,type Position,type ShelfItem} from './shelf'
import type {SourceArea,SourceFragment} from '../../data/model'
import type {Origin} from '../SmartNotes.vue'
import type {Lecture} from '../lecture'
import {ask,tooLarge} from '../lecture-ai'
import {readFile,type Reader,type Sheet,type Region,type Rect} from './reader'
import {selectWords} from './selection'
import {capture,trace,assemble,type Fragment} from './fragments'
import SourceText from './SourceText.vue'
import Thumbnail from './Thumbnail.vue'
const props=defineProps<{work?:string;sources?:SourceFragment[]}>()
const emit=defineEmits<{insert:[lecture:Lecture];notes:[origin:Origin]}>()
const modal=ref<HTMLDialogElement>(),fileInput=ref<HTMLInputElement>(),surface=ref<HTMLDivElement>(),scroller=ref<HTMLDivElement>()
const reader=shallowRef<Reader>(),sheet=shallowRef<Sheet>(),bitmap=shallowRef<HTMLCanvasElement>()
const file=ref(''),error=ref(''),status=ref(''),index=ref(0),zoom=ref(100),query=ref(''),searching=ref(false)
const queue=ref<Fragment[]>([]),mode=ref<'select'|'picture'|'text'|'ocr'>('select')
const frame=ref<Rect>(),sending=ref(false),summary=ref(''),target=ref<Fragment>()
const active=computed(()=>sheet.value?.regions.filter(r=>r.text)||[])
const picked=computed(()=>frame.value&&mode.value==='text'?selectWords(active.value,frame.value).words:[])
const progress=ref<number>()
let recognition:AbortController|undefined
function cancelRecognition(){
  recognition?.abort();recognition=undefined;progress.value=undefined
}
const hint=computed(()=>{
  if(mode.value==='ocr')return 'Обведите одну колонку печатного текста. Русский и английский распознаются на устройстве.'
  if(mode.value==='text')return 'Проведите рамкой по словам. Подсвеченные слова попадут в конспект.'
  if(!active.value.length)return 'На странице нет текстового слоя. Обведите рисунок или выберите «Скан в текст».'
  return mode.value==='select'?'Нажмите на блок для выбора. Ещё раз — чтобы снять. Галочка откроет источник.':'Обведите рисунок вместе с подписями.'
})
const docx=computed(()=>/\.docx$/i.test(file.value))
let request=0,search=0,controller=new AbortController()
const positions=ref<Record<string,Position>>({})
const files=ref<ShelfItem[]>([]),fileId=ref(''),removing=ref(''),notice=ref('')
const inBook=ref(false),focusMark=ref<SourceFragment>()
const removed=ref<{item:Fragment;at:number}>()
const used=computed(()=>props.sources?.filter(s=>fileId.value&&s.fileId===fileId.value)??[])
const marks=computed(()=>[
  ...used.value.map((source,i)=>({source,order:i+1,placed:true})),
  ...queue.value.map(({source},i)=>({source,order:i+1,placed:false}))
].filter(m=>m.source.area&&m.source.page===index.value+1))
const kinds={block:'Блок',frame:'Текст рамкой',image:'Рисунок'}
function areaStyle(a:SourceArea){
  return {left:a.x*100+'%',top:a.y*100+'%',width:a.w*100+'%',height:a.h*100+'%'}
}
function locate(s:SourceFragment){
  focusMark.value=s
  const i=s.page-1
  if(index.value!==i||!sheet.value){void show(i,undefined,s);return}
  centerMark(s)
}
function centerMark(s:SourceFragment){
  const scroll=scroller.value,el=surface.value,a=s.area
  if(!scroll||!el||!a)return
  scroll.scrollTop=(a.y+a.h/2)*el.clientHeight-scroll.clientHeight/2
  scroll.scrollLeft=(a.x+a.w/2)*el.clientWidth-scroll.clientWidth/2
}
function countInWork(id:string){return props.sources?.filter(s=>s.fileId===id).length??0}
async function refresh(){
  try{
    files.value=await listShelf()
    const rows=props.work?await positionsFor(props.work):[]
    positions.value=Object.fromEntries(rows.map(p=>[p.fileId,p]))
  }
  catch{notice.value='Локальная библиотека недоступна. Выбор можно вставить до закрытия окна.'}
}
let sessionWork:string|undefined
function open(){
  sessionWork=props.work
  modal.value?.showModal()
  void refresh()
}
async function forget(id:string){
  try{
    await removeCopy(id)
    files.value=files.value.filter(f=>f.id!==id)
    removing.value=''
  }catch{error.value='Не удалось удалить локальную копию.'}
}
let timer:ReturnType<typeof setTimeout>|undefined
function flush(){
  clearTimeout(timer)
  timer=undefined
  if(!fileId.value||!sessionWork)return
  const session={fileId:fileId.value,work:sessionWork,page:index.value,zoom:zoom.value,queue:JSON.parse(JSON.stringify(queue.value))}
  positions.value[session.fileId]={fileId:session.fileId,work:session.work,page:session.page,pending:queue.value.length}
  void saveSession(session).catch(()=>{notice.value='Не удалось сохранить очередь в браузере. Вставьте фрагменты перед закрытием.'})
}
function scheduleSave(){
  if(!fileId.value)return
  clearTimeout(timer)
  timer=setTimeout(flush,180)
}
watch([queue,index,zoom],scheduleSave,{deep:true})
function savePending(){if(timer)flush()}
window.addEventListener('pagehide',savePending)
onBeforeUnmount(()=>window.removeEventListener('pagehide',savePending))
function reset(){
  cancelRecognition()
  removed.value=undefined
  flush()
  fileId.value='';removing.value='';focusMark.value=undefined;inBook.value=false
  request++;search++;controller.abort()
  reader.value?.close();reader.value=undefined;sheet.value=undefined;bitmap.value=undefined
  queue.value=[];file.value='';error.value='';status.value='';index.value=0;zoom.value=100;query.value=''
  mode.value='select';searching.value=false;sending.value=false;target.value=undefined;summary.value='';frame.value=undefined
}
function close(){modal.value?.close();reset()}
onBeforeUnmount(reset)
async function load(input:File|ShelfItem|undefined){
  if(!input)return
  reset()
  file.value=input.name
  status.value='Открываем документ…'
  const id=request
  try{
    const fresh=input instanceof File
    const bytes=await (fresh?input:await readCopy(input.id)).arrayBuffer()
    const key=fresh?(crypto.subtle?await fingerprint(bytes):''):input.id
    if(id!==request)return
    // PDF.js transfers the buffer to its worker. Snapshot it beforehand.
    const copy=fresh&&key?new Blob([bytes],{type:input.type}):undefined
    const doc=await readFile(input.name,bytes)
    if(id!==request){doc.close();return}
    let page=0
    try{
      if(!key)throw Error('Требуется защищённое соединение')
      const row={id:key,name:input.name,count:doc.count,updated:Date.now()}
      await saveCopy(row,copy)
      const session=props.work?await sessionFor(key,props.work):undefined
      if(id!==request){doc.close();return}
      files.value=[row,...files.value.filter(f=>f.id!==key)]
      fileId.value=key
      if(session){
        page=Math.min(session.page,doc.count-1)
        zoom.value=session.zoom
        queue.value=session.queue
      }
      notice.value=''
    }catch{
      if(id!==request){doc.close();return}
      notice.value='Файл открылся без сохранения. Проверьте свободное место и доступ к хранилищу браузера.'
    }
    reader.value=doc
    await show(page)
  }catch(e){if(id===request){status.value='';error.value=(e as Error).message}}
}
function changeQuery(){
  search++;searching.value=false;error.value=''
}
function selectFile(){
  const input=fileInput.value!
  selectFiles(input.files);input.value=''
}
function selectFiles(list?:FileList|null){
  if(!list?.length)return
  if(list.length===1){void load(list[0]);return}
  reset()
  emit('notes',{name:'',files:Array.from(list)})
}
async function show(i:number,hit?:Region,source?:SourceFragment){
  const doc=reader.value
  if(!doc||i<0||i>=doc.count)return
  const id=++request
  cancelRecognition()
  focusMark.value=source
  search++;searching.value=false;index.value=i;frame.value=undefined;sheet.value=undefined;bitmap.value=undefined
  error.value='';status.value='Готовим страницу…'
  try{
    const page=await doc.page(i)
    if(id!==request)return
    const image=await page.render(1800)
    if(id!==request)return
    sheet.value=page;bitmap.value=image;status.value='';mode.value=page.regions.some(r=>r.text)?'select':'picture'
    await nextTick()
    if(!surface.value||id!==request)return
    surface.value.replaceChildren(image)
    const area=scroller.value!
    area.scrollTop=hit?hit.y/page.height*surface.value.clientHeight-area.clientHeight/3:0
    area.scrollLeft=hit?hit.x/page.width*surface.value.clientWidth-area.clientWidth/3:0
    if(source)centerMark(source)
    modal.value?.querySelector('.pages [aria-current]')?.scrollIntoView({block:'nearest'})
  }catch(e){if(id===request){status.value='';error.value='Страница недоступна. '+(e as Error).message}}
}
const matches=(r:Region)=>!!query.value.trim()&&r.text?.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())
async function find(){
  const doc=reader.value
  if(!doc||!query.value.trim())return
  const id=++search
  searching.value=true;error.value=''
  try{
    for(let n=1;n<=doc.count;n++){
      const i=(index.value+n)%doc.count
      const hit=(await doc.page(i)).regions.find(matches)
      if(id!==search)return
      if(hit){await show(i,hit);return}
    }
    error.value='Совпадений в текстовом слое нет.'
  }catch{if(id===search)error.value='Не удалось выполнить поиск.'}
  finally{if(id===search)searching.value=false}
}
function position(r:Rect){
  const {width,height}=sheet.value!
  return {left:100*r.x/width+'%',top:100*r.y/height+'%',width:100*r.w/width+'%',height:100*r.h/height+'%'}
}
function areaFor(region:Region,original?:string):SourceArea{
  const {width,height}=sheet.value!
  const x=Math.max(0,region.x/width),y=Math.max(0,region.y/height)
  const w=Math.min(1,(region.x+region.w)/width)-x,h=Math.min(1,(region.y+region.h)/height)-y
  return {kind:region.kind==='image'?'image':mode.value==='text'||original?'frame':'block',x,y,w,h}
}
function key(a:SourceArea){
  return [a.kind,...[a.x,a.y,a.w,a.h].map(n=>Math.round(n*1e6))].join('/')
}
const marked=computed(()=>new Map(marks.value.map(m=>[key(m.source.area!),m])))
const blockRegions=computed(()=>mode.value==='select'?sheet.value?.regions.map(r=>{
  const id=key(areaFor(r))
  return {r,id,mark:marked.value.get(id)}
}):undefined)
const repeatable=computed(()=>{
  const s=focusMark.value
  if(!s?.area||s.page!==index.value+1)return
  const id=key(s.area)
  return blockRegions.value?.find(b=>b.id===id&&b.mark?.placed)?.r
})
function removePart(i:number){
  if(target.value===queue.value[i])cancelAI()
  const [item]=queue.value.splice(i,1)
  removed.value={item,at:i}
  focusMark.value=undefined
}
function reveal(source:SourceFragment,placed:boolean,i:number){
  inBook.value=placed;focusMark.value=source
  void nextTick(()=>modal.value?.querySelectorAll('.queue article')[i]?.scrollIntoView({block:'nearest'}))
}
function restore(){
  if(!removed.value)return
  const {item,at}=removed.value
  const i=Math.min(at,queue.value.length)
  queue.value.splice(i,0,item)
  removed.value=undefined
  reveal(item.source,false,i)
}
function toggleMark(m:typeof marks.value[number]){
  if(m.placed)reveal(m.source,true,m.order-1)
  else {inBook.value=false;removePart(m.order-1)}
}
function add(region:Region,original?:string,repeat=false){
  const area=areaFor(region,original)
  if(area.w<=0||area.h<=0)return
  const prev=marked.value.get(key(area))
  if(prev&&!repeat){toggleMark(prev);return}
  const last=removed.value?.item.source
  if(last?.page===index.value+1&&last.area&&key(last.area)===key(area)){restore();return}
  const source:SourceFragment={file:file.value,page:index.value+1,fileId:fileId.value||undefined,area}
  error.value=''
  if(region.text){
    if(original)source.image=original
    source.text=region.text
    queue.value.push({source,value:region.text})
  }else{
    try{
      const image=capture(bitmap.value!,region,bitmap.value!.width/sheet.value!.width)
      const drawing=trace(image,region)
      source.image=image.toDataURL()
      queue.value.push({source,drawing,value:''})
    }catch(e){error.value=(e as Error).message;return}
  }
  inBook.value=false;focusMark.value=undefined
  void nextTick(()=>{const el=modal.value?.querySelector('.queue');if(el)el.scrollTop=el.scrollHeight})
}
function move(i:number,by:number){
  const [item]=queue.value.splice(i,1)
  queue.value.splice(i+by,0,item)
}
let start={x:0,y:0}
function point(e:PointerEvent){
  const b=surface.value!.getBoundingClientRect()
  const clamp=(n:number)=>Math.max(0,Math.min(1,n))
  return {x:clamp((e.clientX-b.left)/b.width)*sheet.value!.width,y:clamp((e.clientY-b.top)/b.height)*sheet.value!.height}
}
function begin(e:PointerEvent){
  if(recognition||mode.value==='select'||e.button!==0||!e.isPrimary)return
  const el=e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  start=point(e);frame.value={...start,w:0,h:0}
}
function drag(e:PointerEvent){
  if(!frame.value||!e.isPrimary)return
  const {x,y}=point(e)
  frame.value={x:Math.min(start.x,x),y:Math.min(start.y,y),w:Math.abs(start.x-x),h:Math.abs(start.y-y)}
}
async function scan(area:Rect){
  const task=recognition=new AbortController()
  const source=bitmap.value!,scale=source.width/sheet.value!.width
  progress.value=0;error.value=''
  try{
    const image=capture(source,area,scale,2200)
    const {recognize}=await import('./ocr')
    const text=await recognize(image,task.signal,p=>{if(!task.signal.aborted)progress.value=p})
    if(!task.signal.aborted)add({...area,kind:'text',text},capture(source,area,scale).toDataURL())
  }catch(e){
    if(!task.signal.aborted)error.value=e instanceof Error?e.message:'Не удалось распознать область.'
  }finally{if(recognition===task)cancelRecognition()}
}
function finish(e:PointerEvent){
  if(!frame.value||!e.isPrimary)return
  drag(e)
  const area=frame.value
  frame.value=undefined
  if(area.w<4||area.h<4){error.value='Потяните за угол нужной области, чтобы выделить её рамкой.';return}
  if(mode.value==='text'){
    const {text}=selectWords(active.value,area)
    if(!text){error.value='В выделении нет текста. Попробуйте режим «Рисунок».';return}
    add({...area,kind:'text',text})
  }else if(mode.value==='ocr')void scan(area)
  else add({...area,kind:'image'})
}
function cancelAI(){controller.abort();sending.value=false;target.value=undefined;summary.value=''}
async function send(){
  if(!target.value)return
  controller=new AbortController()
  const {signal}=controller
  sending.value=true;error.value=''
  try{
    const response=await ask(target.value.value,'summary',signal)
    if(!signal.aborted)summary.value=response.text
  }catch(e){if(!signal.aborted)error.value=(e as Error).message}
  finally{if(!signal.aborted)sending.value=false}
}
function apply(){
  let lecture:Lecture
  try{lecture=assemble(queue.value)}
  catch(e){error.value=(e as Error).message;return}
  // Release the modal's focus trap before the sheet restores its text selection.
  modal.value?.close()
  emit('insert',lecture)
  queue.value=[]
  reset()
}
defineExpose({open,close})
</script>
<template>
  <Teleport to="body">
    <dialog ref="modal" class="doc-import" :class="{loaded:reader}" aria-labelledby="import-title" @cancel.prevent="close">
      <header>
        <div><h2 id="import-title">{{file||'Импорт из PDF и Word'}}</h2>
          <small>{{docx?'Страницы DOCX зависят от шрифтов и могут отличаться от Word.':'Файлы и выбор сохраняются в этом браузере.'}}</small>
        </div>
        <button class="dismiss" aria-label="Закрыть импорт" @click="close">×</button>
      </header>
      <p v-if="notice" class="error" role="status">{{notice}}</p>
      <input ref="fileInput" hidden type="file" multiple accept=".pdf,.docx" @change="selectFile">
      <section v-if="!reader" class="start">
        <button class="drop" @click="fileInput?.click()" @dragover.prevent @drop.prevent="selectFiles($event.dataTransfer?.files)">
          <strong>Выберите PDF или DOCX</strong><span>Можно выбрать или перетащить несколько файлов и задать порядок</span>
        </button>
        <div v-if="files.length" class="shelf">
          <h3>Мои файлы</h3>
          <div v-for="item in files" :key="item.id" class="entry">
            <template v-if="removing!==item.id">
              <button class="reopen" @click="load(item)">
                <span class="format" :class="{word:/\.docx$/i.test(item.name)}">{{/\.docx$/i.test(item.name)?'DOCX':'PDF'}}</span>
                <span><strong>{{item.name}}</strong>
                  <small>Стр. {{(positions[item.id]?.page??0)+1}} из {{item.count}}
                    <template v-if="positions[item.id]?.pending"> · В очереди {{positions[item.id].pending}}</template>
                    <template v-if="countInWork(item.id)"> · В тетради {{countInWork(item.id)}}</template>
                  </small>
                </span>
              </button>
              <button class="remove" :aria-label="'Удалить копию '+item.name" title="Удалить локальную копию" @click="removing=item.id">×</button>
            </template>
            <div v-else class="confirm">
              <p>Удалить «{{item.name}}» и очереди этого файла из браузера? Вставленные фрагменты останутся в тетрадях.</p>
              <button class="quiet" @click="removing=''">Оставить</button>
              <button class="quiet" @click="forget(item.id)">Удалить копию</button>
            </div>
          </div>
        </div>
        <p v-else>Соберите конспект из абзацев, таблиц и рисунков с разных страниц.</p>
        <details v-if="sources?.length"><summary>Исходные фрагменты · {{sources.length}}</summary>
          <article v-for="(s,i) in sources" :key="i"><small>{{s.file}} · стр. {{s.page}}</small>
            <SourceText v-if="s.text" :text="s.text"/><img v-if="s.image" :src="s.image" alt="Исходный фрагмент">
          </article>
        </details>
        <p v-if="status" role="status">{{status}}</p>
      </section>
      <template v-else>
        <div class="tools">
          <button :disabled="!index" aria-label="Предыдущая страница документа" @click="show(index-1)">←</button>
          <span>{{index+1}} / {{reader.count}}</span>
          <button :disabled="index+1>=reader.count" aria-label="Следующая страница документа" @click="show(index+1)">→</button>
          <select v-model="zoom" aria-label="Масштаб документа">
            <option v-for="n in [75,100,125,150,200,250]" :key="n" :value="n">{{n}}%</option>
          </select>
          <form @submit.prevent="find"><input v-model="query" type="search" aria-label="Поиск в документе" placeholder="Найти текст" @input="changeQuery">
            <button :disabled="!query.trim()||searching">{{searching?'Ищем…':'Найти'}}</button>
          </form>
          <fieldset class="modes" :disabled="progress!==undefined">
            <button :aria-pressed="mode==='select'" @click="mode='select'">Блоки</button>
            <button :disabled="!active.length" :aria-pressed="mode==='text'" @click="mode='text'">Текст рамкой</button>
            <button :aria-pressed="mode==='picture'" @click="mode='picture'">Рисунок</button>
            <button :aria-pressed="mode==='ocr'" @click="mode='ocr'">Скан в текст</button>
          </fieldset>
        </div>
        <div class="doc-layout">
          <nav class="pages" aria-label="Миниатюры страниц">
            <button v-for="n in reader.count" :key="n" :aria-label="'Страница '+n" :aria-current="n===index+1?'page':undefined" @click="show(n-1)">
              <Thumbnail :reader="reader" :index="n-1"/>
            </button>
          </nav>
          <section class="viewer">
            <div v-if="progress!==undefined" class="processing" role="status">
              <span>Распознавание · {{progress}}%</span>
              <progress :value="progress" max="100"></progress>
              <button @click="cancelRecognition">Отменить</button>
            </div>
            <small v-else-if="sheet">{{hint}}</small>
            <div ref="scroller" class="scroller">
              <p v-if="status" role="status">{{status}}</p>
              <div v-if="sheet" class="paper" :class="{framing:mode!=='select'}" :style="{width:zoom+'%'}"
                @pointerdown="begin" @pointermove="drag" @pointerup="finish" @pointercancel="frame=undefined">
                <div ref="surface" class="surface"></div>
                <div v-for="m in marks" :key="String(m.placed)+m.order" class="mark"
                  :class="[m.source.area!.kind,{placed:m.placed,focused:focusMark===m.source}]" :style="areaStyle(m.source.area!)">
                  <button class="badge" :class="{inside:m.source.area!.x<.07}"
                    :aria-label="(m.placed?'Показать источник ':'Снять выбор ')+m.order" :title="m.placed?'Показать в тетради':'Снять выбор'"
                    @pointerdown.stop @click.stop="toggleMark(m)">{{m.placed?'✓':m.order}}</button>
                </div>
                <template v-if="mode==='select'">
                  <button v-for="({r,mark},j) in blockRegions" :key="j" class="region" :class="{hit:matches(r)}"
                    :aria-pressed="mark?.placed===false"
                    :title="mark?.placed?'Показать в тетради':mark?'Снять выбор':'Добавить в конспект'"
                    :style="position(r)" :aria-label="r.text|| (r.lines?'Линии схемы':'Изображение')" @click="add(r)"></button>
                </template>
                <div v-for="(word,j) in picked" :key="'w'+j" class="picked" :style="position(word)"></div>
                <div v-if="frame" class="frame" :class="{image:mode==='picture'}" :style="position(frame)"></div>
              </div>
            </div>
          </section>
          <section class="doc-side">
            <div class="lists">
              <button :aria-pressed="!inBook" @click="inBook=false">В конспект · {{queue.length}}</button>
              <button :aria-pressed="inBook" :disabled="!used.length" @click="inBook=true">В тетради · {{used.length}}</button>
            </div>
            <div class="legend"><span>Блок</span><span class="frame-label">Текст рамкой</span><span class="image-label">Рисунок</span></div>
            <div v-if="inBook" class="queue">
              <article v-for="(s,i) in used" :key="i" :class="[s.area?.kind,{current:focusMark===s}]">
                <button class="locate" @click="locate(s)">✓ {{s.area?kinds[s.area.kind]:'Фрагмент'}} · стр. {{s.page}}</button>
                <SourceText v-if="s.text" :text="s.text"/><img v-if="s.image" :src="s.image" alt="Исходный рисунок">
                <button v-if="focusMark===s&&repeatable" class="quiet" @click="add(repeatable,undefined,true)">Добавить ещё раз</button>
              </article>
            </div>
            <div v-else class="queue">
              <div v-if="removed" class="recover" role="status">Выбор снят <button @click="restore">Вернуть</button></div>
              <div v-if="!queue.length" class="empty-queue">
                <strong>Соберите конспект</strong>
                <p>Выберите блоки на странице или обведите часть текста и рисунки рамкой.</p>
                <p>Здесь можно поправить текст и изменить порядок перед вставкой.</p>
              </div>
              <article v-for="(part,i) in queue" :key="i" :class="[part.source.area?.kind,{current:focusMark===part.source}]">
                <div class="row"><button class="locate" title="Показать на странице" @click="locate(part.source)">{{i+1}} · {{part.source.text&&part.source.image?'Скан':part.source.area?kinds[part.source.area.kind]:'Фрагмент'}} · стр. {{part.source.page}}</button>
                  <button :aria-label="'Выше '+(i+1)" :disabled="!i" @click="move(i,-1)">↑</button>
                  <button :aria-label="'Ниже '+(i+1)" :disabled="i===queue.length-1" @click="move(i,1)">↓</button>
                  <button :aria-label="'Удалить фрагмент '+(i+1)" @click="removePart(i)">×</button>
                </div>
                <template v-if="part.drawing">
                  <p v-if="part.diagram">Узлы · {{part.diagram.nodes.length}} &nbsp; Стрелки · {{part.diagram.edges.length}}</p>
                  <svg v-else :viewBox="'0 0 '+part.drawing.width+' '+part.drawing.height" role="img" aria-label="Штрихи рисунка">
                    <polyline v-for="(line,k) in part.drawing.strokes" :key="k" :points="line.join(' ')" fill="none" stroke="#1746a2" stroke-width="1.6"/>
                  </svg>
                  <button v-if="part.diagram" class="link-btn" @click="part.diagram=undefined">Вернуть обводку</button>
                </template>
                <textarea v-model="part.value" :rows="part.drawing?1:4" :aria-label="'Фрагмент '+(i+1)" :readonly="target===part" placeholder="Подпись"></textarea>
                <div v-if="part.source.text" class="row">
                  <label><input type="checkbox" v-model="part.formatted"> Markdown</label>
                  <button :disabled="!!target||!part.value.trim()" @click="target=part">Сократить с ИИ</button>
                </div>
                <details class="original" :open="!!part.source.image&&!!part.source.text">
                  <summary>Оригинал</summary>
                  <img v-if="part.source.image" :src="part.source.image" alt="Выделенная область">
                  <SourceText v-else-if="part.source.text" :text="part.source.text"/>
                </details>
                <div v-if="target===part" class="consent">
                  <template v-if="summary">
                    <textarea v-model="summary" rows="6" aria-label="Ответ ИИ"></textarea>
                    <button @click="part.value=summary;part.formatted=true;cancelAI()">Принять текст</button>
                  </template>
                  <template v-else>
                    <p>Отправить текст этого фрагмента через сервер Plottery в OpenRouter и DeepSeek?</p>
                    <p v-if="tooLarge(part.value)">Сократите текст до 96 КБ.</p>
                    <button :disabled="sending||tooLarge(part.value)" @click="send">{{sending?'Обработка…':'Отправить текст'}}</button>
                  </template>
                  <button @click="cancelAI()">Отмена</button>
                </div>
              </article>
            </div>
          </section>
        </div>
      </template>
      <p class="error" role="alert" v-if="error">{{error}}</p>
      <footer v-if="reader">
        <button class="quiet" @click="reset">Мои файлы</button>
        <button class="quiet" :disabled="!!target||progress!==undefined" @click="emit('notes',{reader,name:file,fileId,full:true})">Весь текст без сокращений</button>
        <button class="quiet whole" :disabled="!!target||progress!==undefined" title="Текст всех страниц и выбранные рисунки" @click="emit('notes',{reader,name:file,fileId,queue})">Конспект по всему файлу</button>
        <button class="primary" :disabled="!queue.length||!!target||progress!==undefined" @click="apply">Вставить в тетрадь</button>
      </footer>
    </dialog>
  </Teleport>
</template>
<style scoped>
.doc-import{width:min(520px,96vw);max-width:96vw;max-height:94dvh;margin:auto;background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:18px;padding:0;overflow:auto}
.doc-import::backdrop{background:#101c378f}
.loaded[open]{display:flex;flex-direction:column;width:min(1360px,96vw);height:94dvh}
header,footer,.tools,.row,.modes,form{display:flex;align-items:center;gap:6px}
header,footer,.tools{justify-content:space-between;padding:14px 20px}
footer{flex-wrap:wrap}
header div{min-width:0}
h2{font-size:1.2rem;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
small,.start p,.queue p,summary{color:var(--muted);font-size:.85rem}
.start{padding:8px 20px 24px;display:grid;gap:14px}
.drop{background:var(--tint);color:var(--accent);border-radius:12px;border:1px dashed var(--accent);display:grid;gap:6px;padding:36px 12px}
.tools{border-block:1px solid var(--line);justify-content:start;flex-wrap:wrap;font-size:.88rem;padding-block:8px}
.tools button,.row button,select,.consent button,.tools input,textarea{padding:7px 10px;border-radius:8px;background:var(--bg);color:var(--text);border:1px solid var(--line);font:inherit}
form{margin-inline:auto}
.tools input{background:var(--surface);width:clamp(110px,16vw,245px)}
.tools [aria-pressed=true],button[aria-current],.tools button:hover,.row button:hover{background:var(--tint);color:var(--accent);border-color:var(--accent)}
button:disabled{opacity:.48;cursor:not-allowed}
.doc-layout{display:grid;grid-template-columns:100px minmax(0,1fr) minmax(290px,29%);flex:1;min-height:0;background:var(--bg)}
.pages,.queue,.scroller{overflow:auto;overscroll-behavior:contain;padding:12px}
.pages{display:block;border:0;border-radius:0}
.pages button{display:block;width:100%;border:1px solid transparent;border-radius:7px;padding:4px;margin-bottom:8px;font-size:.78rem}
.viewer,.doc-side{min-height:0;display:flex;flex-direction:column;min-width:0}
.viewer small{padding:10px 10px 0;text-align:center}
.scroller{flex:1}
.paper{position:relative;margin:auto;box-shadow:0 3px 14px #0002;overflow:hidden}
.framing{cursor:crosshair;touch-action:none;user-select:none}
.surface :deep(canvas){display:block;width:100%}
.region,.paper>.frame{position:absolute;background:transparent;padding:0;min-width:0;min-height:0;border:0;border-radius:2px}
.region:hover,.region:focus-visible{background:#366bff20;outline:2px solid #366bff;outline-offset:-1px}
.region.hit{background:#ffc21c55}
.doc-import{--mark:#137b67}
.start{grid-template-columns:minmax(0,1fr)}
.shelf h3{padding:0 0 6px;font-size:.94rem}
.entry,.reopen{display:flex;align-items:center;gap:12px}
.entry{border-top:1px solid var(--line);padding:4px 0}
.reopen{flex:1;min-width:0;padding:10px 6px;text-align:left;border-radius:9px}
.reopen:hover,.remove:hover,.lists [aria-pressed=true]{background:var(--tint);color:var(--accent)}
.reopen span:last-child{min-width:0;display:grid;gap:4px}
.reopen strong{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-weight:600}
.reopen small{font-size:.78rem}
.format{flex:none;display:grid;place-items:center;background:#ffe9e2;color:#a23f2a;font-size:.69rem;font-weight:700;width:44px;height:44px;border-radius:10px}
.format.word{color:#2253aa;background:#e1ecff}
.remove{padding:5px 10px;border-radius:8px;font-size:1.15rem;color:var(--muted)}
.confirm{overflow-wrap:anywhere;min-width:0;padding-block:8px}
.confirm p{margin-bottom:8px}
.lists,.legend{display:flex;gap:5px;padding:10px 10px 0;align-items:center}
.lists button{border-radius:8px;flex:1;font-size:.84rem;padding:9px 3px;font-weight:600}
.legend{font-size:.74rem;color:var(--muted);gap:12px;flex-wrap:wrap}
.legend span{display:flex;align-items:center;gap:4px}
.legend span:before{content:"";width:8px;height:8px;border-radius:2px;background:var(--mark)}
.frame-label,.mark.frame,article.frame{--mark:#3262cc}
.image-label,.mark.image,article.image,.frame.image{--mark:#b85412}
.mark,.paper>.frame{position:absolute;pointer-events:none;border:1.6px solid var(--mark);background:color-mix(in srgb,var(--mark) 13%,transparent);border-radius:3px;outline:none;z-index:1}
.paper>.frame:not(.image){--mark:#3262cc}
.mark.placed{border-style:dashed;background:color-mix(in srgb,var(--mark) 7%,transparent)}
.mark.focused{outline:2px solid var(--mark);outline-offset:2px}
.badge{position:absolute;top:-1px;right:100%;background:var(--mark);color:white;min-width:18px;line-height:18px;padding:0 3px;text-align:center;font-size:11px;font-weight:bold;border-radius:4px 0 0 4px;pointer-events:auto}
.badge:hover,.badge:focus-visible{outline:2px solid var(--mark);outline-offset:1px}
.badge.inside{left:0;right:auto;border-radius:2px}
.queue article{border-left:3px solid var(--mark)}
.queue article.current{border-color:var(--mark);box-shadow:0 0 0 2px color-mix(in srgb,var(--mark) 17%,transparent)}
.recover{position:sticky;top:0;background:var(--tint);display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border-radius:9px;font-size:.85rem;z-index:2}
.recover button{color:var(--accent);font-weight:600}
.empty-queue{padding:16px 8px;display:grid;gap:10px;font-size:.93rem}
.queue .locate{font-size:.78rem;font-weight:600;margin-right:auto;border:none;background:transparent;color:var(--text);text-align:left;padding:3px 0}
.queue .locate:hover{text-decoration:underline;color:var(--accent)}
@media(max-width:720px){.lists{padding-top:5px}.legend{padding-top:4px}.lists button{padding:5px}}
.doc-side{overflow:hidden;background:var(--surface);border-left:1px solid var(--line)}
h3{font-size:1rem;margin:0;padding:14px 14px 4px}
.queue{display:flex;flex-direction:column;gap:12px}
article{flex:none;display:grid;min-width:0;gap:8px;padding:10px;border:1px solid var(--line);border-radius:12px;overflow-wrap:anywhere}
article p{white-space:pre-wrap}
article textarea{width:100%;min-width:0;resize:vertical;font-size:.9rem;line-height:1.45}
article img,article svg{width:100%;max-height:155px;object-fit:contain;background:white}
.row{font-size:.79rem;flex-wrap:wrap}
.row button{padding:5px 8px}
.row small,.row label{margin-right:auto}
summary{cursor:pointer}
.consent{padding:10px;background:var(--tint);border-radius:8px}
footer{border-top:1px solid var(--line);flex-wrap:wrap}
.whole{margin-left:auto}
@media(max-width:600px){footer .quiet,footer .primary{font-size:.78rem;padding:7px 9px}footer .primary{flex:1}}
.picked{position:absolute;pointer-events:none;background:#3564df4a;outline:1px solid #3564df66;border-radius:2px}
.modes{margin:0;border:0;padding:0;min-width:0;flex-wrap:wrap;justify-content:center}
.processing{display:flex;align-items:center;justify-content:center;gap:10px;padding:10px;font-size:.85rem;flex-wrap:wrap}
.processing progress{width:100px;accent-color:var(--accent)}
.processing button{color:var(--accent)}
.original{min-width:0;border-top:1px solid var(--line);margin-top:3px;padding-top:7px}
.original summary{display:flex;gap:8px;align-items:center;list-style:none;padding:3px 1px;font-weight:500}
.original summary:before{content:"";width:6px;height:6px;border-right:1.5px solid currentColor;border-bottom:1.5px solid currentColor;transform:rotate(-45deg);margin-left:2px}
.original[open] summary:before{transform:rotate(45deg)}
.original[open] summary{color:var(--accent)}
.original .excerpt,.original img{display:block;margin:7px 0 0;border-radius:7px}
.original .excerpt{display:grid}
.original img{background:white;padding:0;max-height:300px}
.queue .row label{display:flex;gap:5px;align-items:center;color:var(--muted)}
.queue .row button:not(.locate){background:transparent;border-color:transparent;color:var(--muted)}
.queue .row button:not(.locate):hover{background:var(--tint);color:var(--accent)}
.error{padding:8px 20px;color:var(--text);background:#ee704628}
@media(max-width:970px){
.doc-layout{grid-template-columns:minmax(0,1fr) 285px}
.pages{display:none}
.modes{margin:auto}
}
@media(max-width:720px){
header,footer,.tools{padding:8px 10px}
.tools,header small{font-size:.78rem}
form{flex:1}
.tools input{min-width:0;flex:1;width:80px}
.tools button,select,.tools input{padding:6px}
.doc-layout{grid-template-columns:1fr;grid-template-rows:minmax(0,1.4fr) minmax(0,1fr);min-height:325px}
.doc-side{border-top:1px solid var(--line)}
h3{padding-block:6px 0}
}
</style>
