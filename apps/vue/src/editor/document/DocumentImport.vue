<script setup lang="ts">
import {computed,ref,shallowRef,onBeforeUnmount,nextTick} from 'vue'
import type {SourceFragment} from '../../data/model'
import type {Lecture} from '../lecture'
import {ask,tooLarge} from '../lecture-ai'
import {readFile,type Reader,type Sheet,type Region,type Rect} from './reader'
import {capture,trace,assemble,type Fragment} from './fragments'
import Thumbnail from './Thumbnail.vue'

defineProps<{sources?:SourceFragment[]}>()
const emit=defineEmits<{insert:[lecture:Lecture]}>()
const modal=ref<HTMLDialogElement>(),fileInput=ref<HTMLInputElement>(),surface=ref<HTMLDivElement>(),scroller=ref<HTMLDivElement>()
const reader=shallowRef<Reader>(),sheet=shallowRef<Sheet>(),bitmap=shallowRef<HTMLCanvasElement>()
const file=ref(''),error=ref(''),status=ref(''),index=ref(0),zoom=ref(100),query=ref(''),searching=ref(false)
const queue=ref<Fragment[]>([]),mode=ref<'select'|'picture'|'text'>('select')
const frame=ref<Rect>(),sending=ref(false),summary=ref(''),target=ref<Fragment>()
const active=computed(()=>sheet.value?.regions.filter(r=>r.text)||[])
const docx=computed(()=>/\.docx$/i.test(file.value))
let request=0,search=0,controller=new AbortController()
function reset(){
  request++;search++;controller.abort()
  reader.value?.close();reader.value=undefined;sheet.value=undefined;bitmap.value=undefined
  queue.value=[];file.value='';error.value='';status.value='';index.value=0;zoom.value=100;query.value=''
  mode.value='select';searching.value=false;sending.value=false;target.value=undefined;summary.value='';frame.value=undefined
}
function close(){modal.value?.close();reset()}
onBeforeUnmount(reset)
async function load(input:File|undefined){
  if(!input)return
  reset()
  file.value=input.name
  status.value='Открываем документ…'
  const id=request
  try{
    const doc=await readFile(input)
    if(id!==request){doc.close();return}
    reader.value=doc
    await show(0)
  }catch(e){if(id===request){status.value='';error.value=(e as Error).message}}
}
function changeQuery(){
  search++;searching.value=false;error.value=''
}
function selectFile(){
  const input=fileInput.value!
  void load(input.files?.[0]);input.value=''
}
async function show(i:number,hit?:Region){
  const doc=reader.value
  if(!doc||i<0||i>=doc.count)return
  const id=++request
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
function add(region:Region){
  const source:SourceFragment={file:file.value,page:index.value+1}
  error.value=''
  if(region.text){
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
  if(mode.value==='select'||e.button!==0||!e.isPrimary)return
  const el=e.currentTarget as HTMLElement
  el.setPointerCapture(e.pointerId)
  start=point(e);frame.value={...start,w:0,h:0}
}
function drag(e:PointerEvent){
  if(!frame.value||!e.isPrimary)return
  const {x,y}=point(e)
  frame.value={x:Math.min(start.x,x),y:Math.min(start.y,y),w:Math.abs(start.x-x),h:Math.abs(start.y-y)}
}
function finish(e:PointerEvent){
  if(!frame.value||!e.isPrimary)return
  drag(e)
  const area=frame.value
  frame.value=undefined
  if(area.w<4||area.h<4){error.value='Потяните за угол нужной области, чтобы выделить её рамкой.';return}
  if(mode.value==='text'){
    const text=active.value.filter(r=>r.x+r.w>area.x&&r.y+r.h>area.y&&r.x<area.x+area.w&&r.y<area.y+area.h)
      .map(r=>r.text).join('\n')
    if(!text){error.value='В выделении нет текста. Попробуйте режим «Рисунок».';return}
    add({...area,kind:'text',text})
  }else add({...area,kind:'image'})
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
  try{emit('insert',assemble(queue.value));close()}
  catch(e){error.value=(e as Error).message}
}
</script>
<template>
  <button class="glyph-action" @mousedown.prevent @click="modal?.showModal()">PDF и Word</button>
  <Teleport to="body">
    <dialog ref="modal" class="doc-import" :class="{loaded:reader}" aria-labelledby="import-title" @cancel.prevent="close">
      <header>
        <div><h2 id="import-title">{{file||'Импорт из PDF и Word'}}</h2>
          <small>{{docx?'Страницы DOCX зависят от шрифтов и могут отличаться от Word.':'Файл открывается на этом устройстве.'}}</small>
        </div>
        <button class="dismiss" aria-label="Закрыть импорт" @click="close">×</button>
      </header>
      <input ref="fileInput" hidden type="file" accept=".pdf,.docx" @change="selectFile">
      <section v-if="!reader" class="start">
        <button class="drop" @click="fileInput?.click()" @dragover.prevent @drop.prevent="load($event.dataTransfer?.files[0])">
          <strong>Выберите PDF или DOCX</strong><span>или перетащите файл сюда</span>
        </button>
        <p>Соберите конспект из абзацев, таблиц и рисунков с разных страниц.</p>
        <details v-if="sources?.length"><summary>Исходные фрагменты · {{sources.length}}</summary>
          <article v-for="(s,i) in sources" :key="i"><small>{{s.file}} · стр. {{s.page}}</small>
            <p v-if="s.text">{{s.text}}</p><img v-if="s.image" :src="s.image" alt="Исходный фрагмент">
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
          <div class="modes">
            <button :aria-pressed="mode==='select'" @click="mode='select'">Блоки</button>
            <button :disabled="!active.length" :aria-pressed="mode==='text'" @click="mode='text'">Текст рамкой</button>
            <button :aria-pressed="mode==='picture'" @click="mode='picture'">Рисунок</button>
          </div>
        </div>
        <div class="doc-layout">
          <nav class="pages" aria-label="Миниатюры страниц">
            <button v-for="n in reader.count" :key="n" :aria-label="'Страница '+n" :aria-current="n===index+1?'page':undefined" @click="show(n-1)">
              <Thumbnail :reader="reader" :index="n-1"/>
            </button>
          </nav>
          <section class="viewer">
            <small v-if="sheet">{{!active.length?'На странице нет текстового слоя. Выделите рисунок рамкой.':mode==='select'?'Нажмите на абзац, таблицу или рисунок.':mode==='text'?'Обведите нужные абзацы. Они добавятся целиком.':'Обведите область для обводки вместе с подписями.'}}</small>
            <div ref="scroller" class="scroller">
              <p v-if="status" role="status">{{status}}</p>
              <div v-if="sheet" class="paper" :class="{framing:mode!=='select'}" :style="{width:zoom+'%'}"
                @pointerdown="begin" @pointermove="drag" @pointerup="finish" @pointercancel="frame=undefined">
                <div ref="surface" class="surface"></div>
                <template v-if="mode==='select'">
                  <button v-for="(r,j) in sheet.regions" :key="j" class="region" :class="{hit:matches(r),added:queue.some(q=>q.source.page===index+1&&q.source.text===r.text&&!!r.text)}"
                    :style="position(r)" :aria-label="r.text|| (r.lines?'Линии схемы':'Изображение')" @click="add(r)"></button>
                </template>
                <div v-if="frame" class="frame" :style="position(frame)"></div>
              </div>
            </div>
          </section>
          <section class="doc-side">
            <h3>В конспект · {{queue.length}}</h3>
            <div class="queue">
              <p v-if="!queue.length">Здесь можно будет проверить текст, исправить переносы и поменять порядок фрагментов.</p>
              <article v-for="(part,i) in queue" :key="i">
                <div class="row"><small>{{i+1}} · стр. {{part.source.page}}</small>
                  <button :aria-label="'Выше '+(i+1)" :disabled="!i" @click="move(i,-1)">↑</button>
                  <button :aria-label="'Ниже '+(i+1)" :disabled="i===queue.length-1" @click="move(i,1)">↓</button>
                  <button :aria-label="'Удалить фрагмент '+(i+1)" @click="queue.splice(i,1);cancelAI()">×</button>
                </div>
                <template v-if="part.drawing">
                  <svg :viewBox="'0 0 '+part.drawing.width+' '+part.drawing.height" role="img" aria-label="Штрихи рисунка">
                    <polyline v-for="(line,k) in part.drawing.strokes" :key="k" :points="line.join(' ')" fill="none" stroke="#1746a2" stroke-width="1.6"/>
                  </svg>
                </template>
                <textarea v-model="part.value" :rows="part.drawing?1:4" :aria-label="'Фрагмент '+(i+1)" :readonly="target===part" placeholder="Подпись"></textarea>
                <div v-if="part.source.text" class="row">
                  <label><input type="checkbox" v-model="part.formatted"> Markdown</label>
                  <button :disabled="!!target||!part.value.trim()" @click="target=part">Сократить с ИИ</button>
                </div>
                <details><summary>Оригинал</summary>
                  <p v-if="part.source.text">{{part.source.text}}</p><img v-if="part.source.image" :src="part.source.image" alt="Оригинал">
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
        <button class="quiet" @click="reset">Другой файл</button>
        <button class="primary" :disabled="!queue.length||!!target" @click="apply">Вставить в тетрадь</button>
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
.region,.frame{position:absolute;background:transparent;padding:0;min-width:0;min-height:0;border:0;border-radius:2px}
.region:hover,.region:focus-visible,.frame{background:#366bff20;outline:2px solid #366bff;outline-offset:-1px}
.region.hit{background:#ffc21c55}
.region.added{background:#1d9d7425;box-shadow:inset 3px 0 #1d9d74}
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
footer{border-top:1px solid var(--line)}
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
