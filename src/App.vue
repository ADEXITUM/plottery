<script setup lang="ts">
import {computed,ref,shallowRef,watch,onMounted,nextTick} from 'vue'
import {useStudio} from './data/store'
import {randomSeed,type Mode,type Alignment} from './data/model'
import {engine} from './handwriting/engine'
import {editText} from './data/paragraphs'
import {asBlob,size,typeset} from './rendering/pages'
import {basename,png,saveBlob,exportBook,vectorPage} from './rendering/exports'
import SheetPreview from './editor/SheetPreview.vue'
import LetterChoices from './handwriting/LetterChoices.vue'
import ProfilePanel,{type ProfileView} from './handwriting/ProfilePanel.vue'
import Icon from './components/Icon.vue'
import BlockEditor from './editor/BlockEditor.vue'
import PaperMargins from './editor/PaperMargins.vue'
import BedDialog from './plotter/BedDialog.vue'

const store=useStudio(), doc=store.state.document, user=store.state.user, handwriting=store.state.handwriting
const mode=ref<Mode>('write'), destination=ref<'scan'|'plot'>('scan'), travel=ref(true)
const profileView=ref<ProfileView|null>(null), current=ref(0), selected=ref(''), tourStep=ref(1)
const tool=ref<'blocks'|'paper'>('blocks'), blockId=ref(''), partId=ref('')
const bedOpen=ref(false)
const tools=[{id:'blocks',name:'Вставки',icon:'insert'},{id:'paper',name:'Бумага',icon:'page'}] as const
const alignments=[
  {id:'left',name:'По левому краю',lines:'M3 4h14M3 8h9M3 12h14M3 16h7'},
  {id:'center',name:'По центру',lines:'M3 4h14M5.5 8h9M3 12h14M6.5 16h7'},
  {id:'right',name:'По правому краю',lines:'M3 4h14M8 8h9M3 12h14M10 16h7'},
] as const
const range=ref({start:0,end:0,head:0}),hasCaret=ref(false)
const preview=ref<InstanceType<typeof SheetPreview>>(),pasteHint=ref('')
const paragraphAt=(offset:number)=>doc.text.slice(0,offset).split('\n').length-1
const alignment=computed(()=>doc.alignments?.[paragraphAt(range.value.head)]??'left')
const caretLetter=computed(()=>{
  const {start,end,head}=range.value
  const at=start===end?head:start
  const char=Array.from(doc.text.slice(at,at+2).normalize('NFC'))[0]
  const previous=Array.from(doc.text.slice(Math.max(0,head-2),head).normalize('NFC')).at(-1)
  for(const c of [char,previous]) {
    if(c && (engine.library[c]?.length || store.drawings[c])) return c
    const base=c?.normalize('NFD')[0]
    if(base && /^[a-z]$/i.test(base) && engine.library[base]) return base
  }
  return ''
})
const insertAfter=computed(()=>hasCaret.value||!doc.text?doc.text.split('\n').slice(0,paragraphAt(range.value.head)+1).filter(p=>p.trim()).length:null)
function align(value:Alignment) {
  const {start,end}=range.value, first=paragraphAt(start),last=paragraphAt(Math.max(start,end-1))
  doc.alignments=doc.text.split('\n').map((_,i)=>i>=first&&i<=last?value:doc.alignments?.[i]??'left')
}
function startWriting() {blockId.value='';partId.value='';selected.value='';hasCaret.value=true;pasteHint.value=''}
async function clipboardPaste() {
  const target=preview.value
  if(!target) return
  target.focusWriting()
  try {
    const text=await navigator.clipboard.readText()
    if(text) target.insertText(text)
    else pasteHint.value='В буфере обмена нет текста.'
  } catch {pasteHint.value='Используйте команду «Вставить» на клавиатуре или сочетание Ctrl+V / ⌘V.'}
}
const scan=shallowRef<HTMLCanvasElement|null>(null), exporting=ref(false), progress=ref(''), error=ref('')
const renderHand=computed(()=>({...handwriting.hand,personalForms:store.activeDrawings}))
const pages=computed(()=>typeset(doc,renderHand.value))
const pageIndex=computed(()=>Math.min(Math.max(0,current.value),pages.value.count-1))
watch(()=>pages.value.count,n=>{current.value=Math.min(current.value,n-1)})
const canOutput=computed(()=>(!!doc.text.trim() || !!doc.blocks.length) && !pages.value.absent.length && !pages.value.issues.length)
const canSave=computed(()=>canOutput.value&&!exporting.value&&(mode.value!=='scan'||!!scan.value))
const sheetSize=computed(()=>size(doc))
const rulings={ruled:'Линейка 8 мм',narrow:'Линейка 6 мм',grid:'Клетка 5 мм',dots:'Точки 5 мм',plain:'Чистый лист'}
const inks={blue:'Синие',dark:'Графит',marker:'Градиент'}
const markerWords={write:'письмо',scan:'письма',plot:'листа'}
onMounted(()=>store.start())
watch(()=>user.theme,theme=>{
  document.documentElement.dataset.theme=theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='tide'?'#10212d':'#fafbf9')
},{immediate:true})
function showOutput() {
  if(!canOutput.value) return
  mode.value=destination.value; selected.value=''
  if(!user.onboarded) user.onboarded=true
}
function changeDestination(next:'scan'|'plot') {mode.value=next;destination.value=next}
function pick(i:number|'own') {
  const c=selected.value, skipped=new Set(handwriting.libraryOnly)
  if(i==='own') skipped.delete(c)
  else {
    handwriting.hand.forms[c]=[i]
    if(store.drawings[c]) skipped.add(c)
  }
  handwriting.libraryOnly=[...skipped];delete handwriting.hand.review
}
async function locateBlock(id:string) {
  await nextTick()
  const page=pages.value.pageOf(id)
  if(page>=0) current.value=page
}
function selectBlock(id:string,part='') {
  const block=doc.blocks.find(b=>b.id===id)
  if(!block) return
  if(part || blockId.value!==id) partId.value=part || (block.kind==='diagram'?block.nodes[0].id:'')
  blockId.value=id;tool.value='blocks';selected.value=''
}
function chooseTool(id:typeof tool.value) {
  tool.value=id
  if(id==='blocks' && !blockId.value && doc.blocks.length) {
    selectBlock(doc.blocks[0].id);locateBlock(doc.blocks[0].id)
  }
}
function moveNode(id:string,part:string,x:number,y:number) {
  const block=doc.blocks.find(b=>b.id===id)
  const node=block?.kind==='diagram' && block.nodes.find(n=>n.id===part)
  if(node) Object.assign(node,{x,y})
}
function placeBlock(id:string,after:number|null) {
  const block=doc.blocks.find(b=>b.id===id)
  if(block) {block.after=after;locateBlock(id)}
}
function openGuide() {
  tourStep.value=2;profileView.value='guide'
}
function turnPage(value:number) {if(Number.isFinite(value)) current.value=Math.min(pages.value.count-1,Math.max(0,Math.floor(value)))}
async function download(all=false) {
  if(!canSave.value) return
  exporting.value=true; error.value=''
  try {
    if(all) {
      const snapshot=JSON.parse(JSON.stringify(doc)), hand=JSON.parse(JSON.stringify(renderHand.value))
      const layout=typeset(snapshot,hand)
      await exportBook(layout,snapshot,mode.value,user.theme,n=>{progress.value='Подготовка '+n+' из '+layout.count},user.bed&&JSON.parse(JSON.stringify(user.bed)))
    } else {
      const isScan=mode.value==='scan', index=pageIndex.value
      const filename=basename(doc)+'-'+String(index+1).padStart(3,'0')+(isScan?'.png':'.svg')
      const blob=isScan?await png(scan.value!):asBlob(vectorPage(pages.value,index,doc,mode.value,user.theme,user.bed))
      saveBlob(blob,filename)
    }
  } catch (e) { error.value=e instanceof Error?e.message:'Экспорт не завершился. Попробуйте сохранить лист отдельно.' }
  finally {exporting.value=false;progress.value=''}
}
</script>
<template>
<header class="topbar"><div class="top-inner">
  <a class="brand" href="#" @click.prevent="mode='write'" aria-label="Plottery, редактор"><svg viewBox="0 0 48 40" aria-hidden="true"><defs><linearGradient id="brand-ink"><stop stop-color="var(--start)"/><stop offset="1" stop-color="var(--end)"/></linearGradient></defs><path d="M4 28C9 29 15 17 20 10C25 3 28 5 24 13L16 29C14 34 18 34 22 28C26 22 29 15 31 16C34 17 26 29 31 28Q34 27 37 23Q37 28 44 23"/></svg>Plottery</a>
  <nav aria-label="Этап работы"><button :aria-current="mode==='write'?'step':undefined" @click="mode='write'"><Icon name="pen"/>Письмо</button><span class="nav-divider"></span><button :aria-current="mode!=='write'?'step':undefined" :disabled="!canOutput" @click="showOutput"><Icon name="download"/>Вывод</button></nav>
  <div class="user-tools"><button class="icon-button" :aria-label="user.theme==='tide'?'Светлая тема Абрикос':'Тёмная тема Прилив'" :title="user.theme==='tide'?'Включить Абрикос':'Включить Прилив'" @click="user.theme=user.theme==='tide'?'apricot':'tide'"><Icon :name="user.theme==='tide'?'sun':'moon'"/></button><button class="user-button" @click="profileView='profile'"><Icon name="user"/>{{user.name || 'Профиль'}}</button></div>
</div></header>
<main v-if="store.ready">
  <div class="intro"><div><h1>{{mode==='write'?'Ваше':mode==='scan'?'Скан':'Подготовка'}} <span class="marker" :class="'marker-'+mode" :aria-label="markerWords[mode]" role="img"></span></h1>
    <p>{{mode==='write'?'Нажмите на лист, чтобы писать или вставить текст. Нажмите на объект, чтобы изменить его.':mode==='scan'?'Настройте отпечаток и сохраните лист или весь документ.':'Проверьте траекторию пера перед экспортом в программу плоттера.'}}</p></div>
    <button v-if="mode==='write'" class="primary" :disabled="!canOutput" @click="showOutput"><Icon name="download"/>К выводу</button>
    <button v-else class="quiet" @click="mode='write'"><Icon name="pen"/>Редактировать</button>
  </div>
  <div class="workspace">
    <section id="sheet-view" class="preview">
      <div class="sheet-tools"><input v-if="mode==='write'" v-model="doc.title" class="document-title" aria-label="Название работы" placeholder="Без названия" maxlength="100"><h2 v-else><Icon name="page"/>{{doc.title||'Лист'}}</h2>
        <span class="meta">{{doc.format.toUpperCase()}} · {{rulings[doc.ruling]}}</span>
        <a v-if="mode==='write'" class="mobile-jump" href="#editor-tools">К инструментам</a></div>
      <div v-if="mode==='write'" class="writing-toolbar">
        <div class="alignment-buttons" role="group" aria-label="Выравнивание абзаца"><button v-for="a of alignments" :key="a.id" :aria-label="a.name" :title="a.name" :aria-pressed="alignment===a.id" @mousedown.prevent @click="align(a.id)"><svg viewBox="0 0 20 20" aria-hidden="true"><path :d="a.lines"/></svg></button></div>
        <button class="glyph-action" @mousedown.prevent @click="clipboardPaste">Вставить текст</button>
        <button v-if="hasCaret&&caretLetter&&!blockId" class="glyph-action" @mousedown.prevent @click="selected=selected===caretLetter?'':caretLetter">Начертание «{{caretLetter}}»</button>
        <span v-if="pasteHint" class="meta" role="status">{{pasteHint}}</span>
      </div>
      <SheetPreview ref="preview" :pages="pages" :index="pageIndex" :doc="doc" :mode="mode" :theme="user.theme" :travel="travel" :selection="tool==='blocks'?blockId:''" :part="partId" @select="selectBlock" @move="moveNode" @place="placeBlock" @turn="turnPage" @edit="editText(doc,$event);selected='';pasteHint=''" @activate="startWriting" @range="(start,end,head)=>{range={start,end,head}}" @scan="scan=$event"/>
      <div class="sheet-footer"><span>{{sheetSize.w}} × {{sheetSize.h}} мм</span><div class="pager" aria-label="Навигация по листам"><button :disabled="!pageIndex" aria-label="Предыдущий лист" @click="turnPage(pageIndex-1)"><Icon name="back"/></button>
        <label>Лист <input aria-label="Номер листа" type="number" :value="pageIndex+1" min="1" :max="pages.count" @change="turnPage(Number(($event.target as HTMLInputElement).value)-1); ($event.target as HTMLInputElement).value=String(pageIndex+1)"> из {{pages.count}}</label>
        <button :disabled="pageIndex>=pages.count-1" aria-label="Следующий лист" @click="turnPage(pageIndex+1)"><Icon name="next"/></button></div></div>
    </section>
    <aside>
      <section v-if="mode==='write'&&!user.onboarded" class="welcome"><div class="welcome-head"><h2>{{tourStep===1?'Первое письмо':'Бумага и вывод'}}</h2><button class="dismiss" aria-label="Скрыть знакомство" @click="user.onboarded=true">×</button></div>
        <p>{{tourStep===1?'Подберите свой почерк или начните с готового образца.':'Выберите формат и разлиновку во вкладке «Бумага». Длинный текст продолжится на следующем листе. В «Выводе» можно сохранить скан или штрихи для плоттера.'}}</p>
        <div v-if="tourStep===1" class="inline"><button class="small-action" @click="openGuide">Подобрать почерк</button><button class="link-btn" @click="tourStep=2">Взять образец</button></div>
        <button v-else class="small-action" @click="user.onboarded=true">Понятно</button></section>
      <section class="panel editor-panel" v-if="mode==='write'" id="editor-tools" aria-label="Инструменты редактора">
        <div class="section-switch" role="group" aria-label="Инструменты"><button v-for="t in tools" :key="t.id" :aria-pressed="tool===t.id" @click="chooseTool(t.id)"><Icon :name="t.icon"/>{{t.name}}</button></div>
        <LetterChoices v-if="selected" :letter="selected" :hand="renderHand" :own="store.drawings[selected]" @choose="pick"/>
        <BlockEditor v-if="tool==='blocks'" v-model="doc.blocks" v-model:selection="blockId" v-model:part="partId" :text="doc.text" :pages="pages" :insert-after="insertAfter" @locate="locateBlock"/>
        <template v-else>
        <div class="paper-fields"><label class="field">Формат<select v-model="doc.format" aria-label="Формат листа"><option value="a4">A4</option><option value="a5">A5</option></select></label>
        <label class="field">Ориентация<select v-model="doc.orientation" aria-label="Ориентация"><option value="portrait">Книжная</option><option value="landscape">Альбомная</option></select></label></div>
        <label class="field">Разлиновка<select v-model="doc.ruling" aria-label="Разлиновка"><option v-for="(label,key) of rulings" :key="key" :value="key">{{label}}</option></select></label>
        <PaperMargins :doc="doc"/>
        <button class="quiet" @click="bedOpen=true"><Icon name="plot"/>Стол и калибровка</button>
        <fieldset><legend>Чернила</legend><div class="ink-bar"><button v-for="(label,key) in inks" :key="key" :data-ink="key" :aria-pressed="doc.ink===key" @click="doc.ink=key"><i></i>{{label}}</button></div></fieldset>
        <button class="link-btn" :disabled="!canSave" @click="download()">Сохранить этот лист в SVG</button>
        </template>
        <a class="mobile-jump back-to-sheet" href="#sheet-view">К листу</a>
      </section>
      <section v-else class="panel"><h2>Способ вывода</h2><div class="destinations"><button :aria-pressed="mode==='scan'" @click="changeDestination('scan')"><Icon name="scan"/>Скан</button><button :aria-pressed="mode==='plot'" @click="changeDestination('plot')"><Icon name="plot"/>Плоттер</button></div>
        <template v-if="mode==='scan'"><label class="range-label" for="strength">Дефекты скана <output>{{doc.strength}}%</output></label><input id="strength" v-model.number="doc.strength" type="range" min="0" max="100" step="1"><div class="range-ends"><span>Чистый</span><span>Потёртый</span></div>
        <button class="quiet reset-scan" @click="doc.scanSeed=randomSeed()">Переложить лист</button></template>
        <template v-else><button class="quiet" @click="bedOpen=true"><Icon name="plot"/>Стол и калибровка</button>
        <label class="check"><input v-model="travel" type="checkbox">Показать холостой ход пера</label></template>
        <div class="export-actions"><button class="primary" :disabled="!canSave" @click="download()"><Icon name="download"/>Лист {{pageIndex+1}} · {{mode==='scan'?'PNG':'SVG'}}</button>
        <button v-if="pages.count>1" class="quiet" :disabled="!canSave" @click="download(true)">Все листы · {{mode==='scan'?'PDF':'ZIP с SVG'}}</button></div>
        <p role="status" class="meta">{{progress || (mode==='scan'?'300 пикселей на дюйм в размере листа.':'SVG в миллиметрах от угла каретки. Размещение проверяется по столу.') }}</p>
      </section>
      <p v-if="pages.absent.length" class="warning" role="status">Нет начертаний для {{pages.absent.join(' ')}}.</p>
      <p v-if="pages.issues.length" class="warning" role="status">{{pages.issues[0]}}</p>
      <p v-if="store.saveError||error" class="warning" role="alert">{{store.saveError || error}}</p>
    </aside>
  </div>
</main>
<BedDialog v-if="bedOpen&&store.ready" :doc="doc" :user="user" :pages="pages" :index="pageIndex" @close="bedOpen=false"/>
<ProfilePanel v-if="profileView&&store.ready" :initial="profileView" @close="profileView=null" @tour="profileView=null; mode='write'; tourStep=1; user.onboarded=false"/>
</template>
