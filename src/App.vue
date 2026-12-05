<script setup lang="ts">
import {computed,reactive,ref,shallowRef,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import {useStudio} from './data/store'
import {randomSeed,type Mode,type Alignment,type LetterDocument,type NotebookFrame} from './data/model'
import {engine} from './handwriting/engine'
import {editText} from './data/paragraphs'
import {asBlob,notebookSize,rulingStep,size,typeset} from './rendering/pages'
import {basename,png,saveBlob,exportBook,vectorPage} from './rendering/exports'
import SheetPreview from './editor/SheetPreview.vue'
import HandwritingSize from './editor/HandwritingSize.vue'
import StudioGuide from './editor/StudioGuide.vue'
import LetterChoices from './handwriting/LetterChoices.vue'
import ProfilePanel,{type ProfileView} from './handwriting/ProfilePanel.vue'
import Icon from './components/Icon.vue'
import BlockEditor from './editor/BlockEditor.vue'
import PaperMargins from './editor/PaperMargins.vue'
import CellMeasurements from './editor/CellMeasurements.vue'
import FirstNotebookPage from './editor/FirstNotebookPage.vue'
import PrintAlignment from './editor/PrintAlignment.vue'
import NotebookProfiles from './editor/NotebookProfiles.vue'
import {placeSpread} from './plotter/notebook-layout'
import {notebookPlacement,defaultBed} from './plotter/bed'
import {defaultGrid,notebookSide,pageGrid,redMargin,selectedNotebook} from './data/notebook-paper'
import BedDialog from './plotter/BedDialog.vue'
import DocumentFiles from './editor/DocumentFiles.vue'
import PrintStatus from './plotter/PrintStatus.vue'
import {desktop,observePlotter,plotter} from './plotter/desktop'
import {readDocumentFile} from './data/document-file'

const store=useStudio(), doc=store.state.document, user=store.state.user, handwriting=store.state.handwriting
const editing=ref(true), exportKind=ref<'scan'|'sheet'|'paths'>('scan'), travel=ref(true)
const mode=computed<Mode>(()=>editing.value?'write':exportKind.value==='scan'?'scan':'plot')
const exportMode=computed<Mode>(()=>exportKind.value==='sheet'?'write':mode.value)
const profileView=ref<ProfileView|null>(null), current=ref(0), selected=ref(''), guideOpen=ref(false)
const tool=ref<'text'|'blocks'|'paper'>('text'), blockId=ref(''), partId=ref('')
const bedOpen=ref(false)
const printing=ref(false)
function showBed(print=false){printing.value=print;bedOpen.value=true}
const stopObserving=observePlotter()
onBeforeUnmount(stopObserving)
const browserPrint=shallowRef<ReturnType<typeof readDocumentFile>>(),browserPage=ref(0)
const lastPrintSource=shallowRef<ReturnType<typeof readDocumentFile>>()
let printedEditorRecords=''
function rememberPrint(source?:ReturnType<typeof readDocumentFile>){
  lastPrintSource.value=source
  printedEditorRecords=source?'':JSON.stringify(store.state)
}
function resumePrint(){
  const index=(plotter.value?.page??1)-1
  const saved=lastPrintSource.value??(printedEditorRecords&&printedEditorRecords!==JSON.stringify(store.state)
    ?reactive(JSON.parse(printedEditorRecords) as ReturnType<typeof readDocumentFile>):undefined)
  if(saved){
    browserPrint.value=saved
    browserPage.value=index
  }else{
    turnPage(index)
    showBed(true)
  }
}
const browserPages=computed(()=>{
  const r=browserPrint.value
  if(!r)return
  const forms=window.PocherkStrokes.compile(r.handwriting.notebook.letters)
  for(const c of r.handwriting.libraryOnly??[])delete forms[c]
  return typeset(r.document,{...r.handwriting.hand,personalForms:forms},r.user.bed)
})
async function receiveBrowserPrint() {
  try {
    const raw=await desktop?.TakeBrowserPrint()
    if(!raw)return
    const records=readDocumentFile(raw)
    bedOpen.value=false;guideOpen.value=false
    browserPrint.value=reactive(records)
    browserPage.value=Math.min(Math.max(0,Number(JSON.parse(raw).page)||0),browserPages.value!.count-1)
  } catch(e){browserPrint.value=undefined;error.value=String(e)}
}
let stopInbox:(()=>void)|undefined
onMounted(()=>{
  if(!desktop)return
  stopInbox=window.runtime!.EventsOn('plotter:browser-print',receiveBrowserPrint)
  void receiveBrowserPrint()
})
onBeforeUnmount(()=>stopInbox?.())
async function printCurrent() {
  if(desktop){showBed(true);return}
  if(sendingPrint.value)return
  sendingPrint.value=true;printProblem.value='';printNotice.value=''
  try {
    const response=await fetch('/api/desktop-print',{method:'POST',headers:{'Content-Type':'application/json','X-Plottery-Print':'1'},
      body:JSON.stringify({format:'plottery-document',version:1,records:store.state,page:pageIndex.value})})
    if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Для печати из этой копии откройте файл в настольной Plottery через меню «Документ».')
    const result=await response.json()
    if(!response.ok)throw Error(result.error)
    printNotice.value='Страница передана в Plottery. Выберите плоттер в открывшемся окне.'
  } catch(e){printProblem.value=e instanceof Error?e.message:String(e)}
  finally{sendingPrint.value=false}
}
const printNotice=ref(''),printProblem=ref(''),sendingPrint=ref(false)
const tools=[{id:'text',name:'Текст',icon:'pen'},{id:'paper',name:'Бумага',icon:'page'},{id:'blocks',name:'Вставки',icon:'insert'}] as const
const alignments=[
  {id:'left',name:'По левому краю',lines:'M3 4h14M3 8h9M3 12h14M3 16h7'},
  {id:'center',name:'По центру',lines:'M3 4h14M5.5 8h9M3 12h14M6.5 16h7'},
  {id:'right',name:'По правому краю',lines:'M3 4h14M8 8h9M3 12h14M10 16h7'},
  {id:'justify',name:'По ширине',lines:'M3 4h14M3 8h14M3 12h14M3 16h7'},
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
const pages=computed(()=>typeset(doc,renderHand.value,user.bed))
const pageIndex=computed(()=>Math.min(Math.max(0,current.value),pages.value.count-1))
watch(()=>pages.value.count,n=>{current.value=Math.min(current.value,n-1)})
const canOutput=computed(()=>(!!doc.text.trim() || !!doc.blocks.length) && !pages.value.absent.length && !pages.value.issues.length)
const canSave=computed(()=>canOutput.value&&!exporting.value&&(mode.value!=='scan'||!!scan.value))
const pageDoc=computed(()=>pages.value.paper(pageIndex.value))
const sheetSize=computed(()=>size(pageDoc.value))
const paperProfile=computed(()=>selectedNotebook(doc,user.notebooks))
const firstSide=computed(()=>notebookSide(doc,0))
const rulings={ruled:'Линейка',narrow:'Узкая линейка 6 мм',grid:'Клетка',dots:'Точки',plain:'Чистый лист'}
const measurementError=ref('')
const frameEdges={top:'Сверху',bottom:'Снизу',inner:'У сгиба',outer:'У наружного края'}
function changeFrame(edge:keyof NotebookFrame,event:Event) {
  const input=event.target as HTMLInputElement
  if(input.validity.valid&&Number.isFinite(input.valueAsNumber))doc.frame={...doc.frame,[edge]:input.valueAsNumber}
  input.value=String(doc.frame?.[edge]??0)
}
function changePaperFormat(event:Event) {
  const value=(event.target as HTMLSelectElement).value
  const upright=value==='a4-notebook'
  const format=upright?'notebook':value as LetterDocument['format']
  updatePaper({format,notebookLayout:upright?'upright':undefined,frame:undefined,bedPlacement:undefined,spread:undefined,printOffsets:undefined,
    ...(upright?{orientation:'portrait',notebookSize:{w:210,h:297},ruling:'grid',cellGrid:doc.cellGrid??defaultGrid}:
      format==='notebook'&&doc.notebookLayout==='upright'?{notebookSize:{w:148,h:208.5}}:{})})
}
function updatePaper(changes:Partial<LetterDocument>) {
  const next={...doc,...changes}
  measurementError.value=''
  if(next.format==='notebook'&&next.spread&&next.orientation==='portrait') {
    if(!placeSpread(next,user.bed??defaultBed,next.spread.side)) {
      measurementError.value='Эти размеры не оставляют места для письма при текущей укладке.';return
    }
  } else if(next.spread) {next.spread=undefined;next.bedPlacement=undefined}
  else if(!('bedPlacement' in changes)&&next.format==='notebook'&&doc.bedPlacement?.anchor==='firstLine'&&!doc.bedPlacement.rotated&&
    doc.bedPlacement.x===notebookPlacement.x&&doc.bedPlacement.y===-(pageGrid(doc)?.top??0)) {
    next.bedPlacement={...doc.bedPlacement,y:-(pageGrid(next)?.top??0)}
  }
  Object.assign(doc,next)
}
function changeRedMargin(event:Event) {
  const input=event.target as HTMLInputElement,v=input.valueAsNumber
  if(input.validity.valid && Number.isFinite(v)) {
    const s=pageDoc.value.spread
    if(s) {
      const next={...doc,spread:s}
      if(placeSpread(next,user.bed??defaultBed,s.side,{outerMargin:v})) {
        Object.assign(doc,{firstPageSide:firstSide.value,spread:next.spread,bedPlacement:next.bedPlacement,notebookSize:next.notebookSize,margins:next.margins})
      }
    } else doc.redMarginMm=v
  }
  input.value=String(redMargin(pageDoc.value,notebookSide(doc,pageIndex.value)))
}
function setMeasurement(key:'w'|'h'|'pitch',event:Event) {
  const input=event.target as HTMLInputElement
  const value=input.valueAsNumber
  if(input.validity.valid && Number.isFinite(value)) {
    if(key==='pitch') updatePaper({ruledStep:value})
    else {
      const spread=doc.spread,face=pageDoc.value.spread?.side
      updatePaper({notebookSize:{...notebookSize(pageDoc.value),[key]:value},firstPageSide:firstSide.value,spread:key==='w'&&spread&&face?
        {...spread,side:face,widths:{...spread.widths,[face]:value}}:spread})
    }
  }
  input.value=String(key==='pitch'?rulingStep(doc):notebookSize(pageDoc.value)[key])
}
const inks={blue:'Синие',dark:'Графит',marker:'Градиент'}
onMounted(()=>store.start())
watch(()=>store.ready,ready=>{if(ready&&!user.onboarded&&!browserPrint.value)guideOpen.value=true})
watch(()=>user.theme,theme=>{
  document.documentElement.dataset.theme=theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='tide'?'#10212d':'#fafbf9')
},{immediate:true})
function showExport() {editing.value=false;selected.value='';error.value=''}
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
function closeGuide() {
  guideOpen.value=false;user.onboarded=true
}
async function startWithPaper() {
  closeGuide();editing.value=true;tool.value='paper'
  await nextTick()
  document.querySelector<HTMLButtonElement>('#paper-tool')?.focus()
}
function turnPage(value:number) {if(Number.isFinite(value)) current.value=Math.min(pages.value.count-1,Math.max(0,Math.floor(value)))}
async function download(all=false) {
  if(!canSave.value) return
  exporting.value=true; error.value=''
  try {
    if(all) {
      const snapshot=JSON.parse(JSON.stringify(doc)), hand=JSON.parse(JSON.stringify(renderHand.value))
      const layout=typeset(snapshot,hand,user.bed)
      await exportBook(layout,snapshot,exportMode.value,user.theme,n=>{progress.value='Подготовка '+n+' из '+layout.count},user.bed&&JSON.parse(JSON.stringify(user.bed)))
    } else {
      const isScan=mode.value==='scan', index=pageIndex.value
      const filename=basename(doc)+'-'+String(index+1).padStart(3,'0')+(isScan?'.png':'.svg')
      const blob=isScan?await png(scan.value!):asBlob(vectorPage(pages.value,index,pageDoc.value,exportMode.value,user.theme,user.bed))
      await saveBlob(blob,filename)
    }
  } catch (e) { error.value=e instanceof Error?e.message:'Экспорт не завершился. Попробуйте сохранить лист отдельно.' }
  finally {exporting.value=false;progress.value=''}
}
</script>
<template>
<header class="topbar"><div class="top-inner">
  <a class="brand" href="#" @click.prevent="editing=true" aria-label="Plottery, редактор"><svg viewBox="0 0 48 40" aria-hidden="true"><defs><linearGradient id="brand-ink"><stop stop-color="var(--start)"/><stop offset="1" stop-color="var(--end)"/></linearGradient></defs><path d="M4 28C9 29 15 17 20 10C25 3 28 5 24 13L16 29C14 34 18 34 22 28C26 22 29 15 31 16C34 17 26 29 31 28Q34 27 37 23Q37 28 44 23"/></svg>Plottery</a>
  <div class="file-tools"><DocumentFiles @opened="editing=true;current=0;blockId='';partId='';selected=''"/></div>
  <div class="user-tools">
    <button class="guide-trigger" aria-label="Как начать" title="Как начать" @click="guideOpen=true" :disabled="!store.ready"><Icon name="help"/><span>Как начать</span></button>
    <button class="icon-button" :aria-label="user.theme==='tide'?'Светлая тема Абрикос':'Тёмная тема Прилив'" :title="user.theme==='tide'?'Включить Абрикос':'Включить Прилив'" @click="user.theme=user.theme==='tide'?'apricot':'tide'"><Icon :name="user.theme==='tide'?'sun':'moon'"/></button>
    <button class="user-button" aria-label="Профиль" @click="profileView='profile'"><Icon name="user"/><span>{{user.name || 'Профиль'}}</span></button>
  </div>
</div></header>
<main v-if="store.ready">
  <header class="work-head">
    <div class="work-heading">
      <h1 v-if="editing"><input v-model="doc.title" class="work-title" aria-label="Название документа" placeholder="Без названия" maxlength="100"></h1>
      <h1 v-else>Экспорт документа</h1>
      <p v-if="editing">{{doc.format==='notebook'?(paperProfile?.name||'Тетрадь'):doc.format.toUpperCase()}} · {{rulings[doc.ruling]}}</p>
      <p v-else>{{doc.title || 'Без названия'}}</p>
    </div>
    <div v-if="editing" class="document-actions">
      <button class="quiet" @click="showExport"><Icon name="download"/>Экспорт</button>
      <button class="primary" :disabled="sendingPrint||(!desktop&&!canOutput)" @click="printCurrent"><Icon name="plot"/>{{plotter?.busy?'Ход печати':pages.count>1?'Печать страницы '+(pageIndex+1):'Печать на плоттере'}}</button>
    </div>
    <button v-else class="quiet" @click="editing=true"><Icon name="back"/>К редактору</button>
  </header>
  <PrintStatus v-if="desktop&&!bedOpen&&!browserPrint" compact @resume="resumePrint"/>
  <p v-if="printProblem" role="alert" class="warning">{{printProblem}}</p>
  <p v-else-if="printNotice||sendingPrint" role="status" class="meta">{{sendingPrint?'Открываем страницу в Plottery…':printNotice}}</p>
  <div class="workspace">
    <section id="sheet-view" class="preview">
      <div v-if="editing" class="writing-toolbar">
        <div class="alignment-buttons" role="group" aria-label="Выравнивание абзаца"><button v-for="a of alignments" :key="a.id" :aria-label="a.name" :title="a.name" :aria-pressed="alignment===a.id" @mousedown.prevent @click="align(a.id)"><svg viewBox="0 0 20 20" aria-hidden="true"><path :d="a.lines"/></svg></button></div>
        <button class="glyph-action" @mousedown.prevent @click="clipboardPaste">Вставить текст</button>
        <button v-if="hasCaret&&caretLetter&&!blockId" class="glyph-action" @mousedown.prevent @click="tool='text';selected=selected===caretLetter?'':caretLetter">Начертание «{{caretLetter}}»</button>
        <a class="mobile-jump" href="#editor-tools">К инструментам</a>
        <span v-if="pasteHint" class="meta" role="status">{{pasteHint}}</span>
      </div>
      <SheetPreview ref="preview" :pages="pages" :index="pageIndex" :doc="pageDoc" :mode="mode" :theme="user.theme" :artwork="!editing&&exportKind==='sheet'" :travel="travel&&exportKind==='paths'" :selection="tool==='blocks'?blockId:''" :part="partId" @select="selectBlock" @move="moveNode" @place="placeBlock" @turn="turnPage" @edit="editText(doc,$event);selected='';pasteHint=''" @activate="startWriting" @range="(start,end,head)=>{range={start,end,head}}" @scan="scan=$event"/>
      <div class="sheet-footer"><span>{{doc.format==='notebook'?(notebookSide(doc,pageIndex)==='left'?'Левая страница · ':'Правая страница · '):''}}{{sheetSize.w}} × {{sheetSize.h}} мм</span><div class="pager" aria-label="Навигация по листам"><button :disabled="!pageIndex" aria-label="Предыдущий лист" @click="turnPage(pageIndex-1)"><Icon name="back"/></button>
        <label>Лист <input aria-label="Номер листа" type="number" :value="pageIndex+1" min="1" :max="pages.count" @change="turnPage(Number(($event.target as HTMLInputElement).value)-1); ($event.target as HTMLInputElement).value=String(pageIndex+1)"> из {{pages.count}}</label>
        <button :disabled="pageIndex>=pages.count-1" aria-label="Следующий лист" @click="turnPage(pageIndex+1)"><Icon name="next"/></button></div></div>
    </section>
    <aside>
      <section class="panel editor-panel" v-if="editing" id="editor-tools" aria-label="Инструменты редактора">
        <div class="section-switch editor-tabs" role="group" aria-label="Инструменты"><button v-for="t in tools" :id="t.id+'-tool'" :key="t.id" :aria-pressed="tool===t.id" @click="chooseTool(t.id)"><Icon :name="t.icon"/>{{t.name}}</button></div>
        <section v-if="tool==='text'" class="text-settings">
          <HandwritingSize :doc="doc"/>
          <fieldset><legend>Чернила</legend><div class="ink-bar"><button v-for="(label,key) in inks" :key="key" :data-ink="key" :aria-pressed="doc.ink===key" @click="doc.ink=key"><i></i>{{label}}</button></div></fieldset>
          <LetterChoices v-if="selected" :letter="selected" :hand="renderHand" :own="store.drawings[selected]" @choose="pick"/>
          <button class="link-btn" @click="profileView='guide'">Подобрать свой почерк</button>
        </section>
        <BlockEditor v-else-if="tool==='blocks'" v-model="doc.blocks" v-model:selection="blockId" v-model:part="partId" :text="doc.text" :pages="pages" :insert-after="insertAfter" @locate="locateBlock"/>
        <div v-else class="paper-settings">
        <NotebookProfiles :doc="doc" :user="user"/>
        <FirstNotebookPage v-if="doc.format==='notebook'" :doc="doc" :bed="user.bed" @change="turnPage(0)"/>
        <details v-if="paperProfile" class="paper-section"><summary>Замеры тетради <small>{{sheetSize.w}} × {{sheetSize.h}} мм</small></summary>
          <div class="paper-section-body"><p>{{rulings[doc.ruling]}}<template v-if="pageGrid(pageDoc)"> · {{pageGrid(pageDoc)!.width}} × {{pageGrid(pageDoc)!.height}} мм</template><template v-else-if="doc.ruling==='ruled'"> · {{rulingStep(doc)}} мм</template></p>
            <p>Красное поле на {{notebookSide(doc,pageIndex)==='left'?'левой':'правой'}} странице · {{redMargin(pageDoc,notebookSide(doc,pageIndex))}} мм от наружного края</p>
            <CellMeasurements v-if="pageGrid(pageDoc)" :doc="doc" :width="notebookSize(pageDoc).w" :side="notebookSide(doc,pageIndex)" readonly/>
          </div></details>
        <details v-else class="paper-section"><summary>Размер и разлиновка <small>{{sheetSize.w}} × {{sheetSize.h}} мм</small></summary>
        <div class="paper-section-body"><div class="paper-fields"><label class="field">Формат<select :value="doc.notebookLayout==='upright'?'a4-notebook':doc.format" aria-label="Формат листа" @change="changePaperFormat"><option value="a4">Лист А4</option><option value="a5">Лист А5</option><option value="notebook">Обычная тетрадь · боком</option><option value="a4-notebook">Тетрадь А4 · прямо</option></select></label>
        <label v-if="doc.notebookLayout!=='upright'" class="field">Ориентация<select :value="doc.orientation" aria-label="Ориентация" @change="updatePaper({orientation:($event.target as HTMLSelectElement).value as LetterDocument['orientation']})"><option value="portrait">Книжная</option><option value="landscape">Альбомная</option></select></label></div>
        <label class="field">Разлиновка<select :value="doc.ruling" aria-label="Разлиновка" @change="updatePaper({ruling:($event.target as HTMLSelectElement).value as LetterDocument['ruling']})"><option v-for="(label,key) of rulings" :key="key" :value="key">{{label}}</option></select></label>
        <div v-if="doc.format==='notebook'" class="dimension-pair">
          <label class="field">Ширина листа, мм<input type="number" min="40" max="500" step=".01" :value="notebookSize(pageDoc).w" @change="setMeasurement('w',$event)"></label>
          <label class="field">Высота листа, мм<input type="number" min="40" max="500" step=".01" :value="notebookSize(pageDoc).h" @change="setMeasurement('h',$event)"></label>
        </div>
        <label v-if="doc.ruling==='ruled'" class="field">Шаг линейки, мм<input type="number" min="3" max="20" step=".1" :value="rulingStep(doc)" @change="setMeasurement('pitch',$event)"></label>
        </div></details>
        <details v-if="doc.notebookLayout==='upright'" class="paper-section"><summary>Рамка страницы</summary>
          <div class="paper-section-body"><p class="meta">Расстояние от края страницы до разлиновки, мм. Поля у сгиба и снаружи меняются местами при перелистывании.</p>
            <div class="dimension-pair"><label v-for="(label,edge) in frameEdges" :key="edge" class="field">{{label}}, мм<input type="number" min="0" max="200" step=".1" :value="doc.frame?.[edge]??0" :disabled="!!paperProfile" @change="changeFrame(edge,$event)"></label></div>
          </div></details>
        <details v-if="!paperProfile&&doc.format==='notebook'" class="paper-section"><summary>{{pageGrid(pageDoc)?'Клетка и красное поле':'Красное поле'}}</summary><div class="paper-section-body">
        <label class="field">От наружного края до красной линии, мм<input type="number" min="0" :max="Math.max(0,sheetSize.w-26)" step=".1" :value="redMargin(pageDoc,notebookSide(doc,pageIndex))" @change="changeRedMargin"></label>
        <p v-if="pageDoc.spread?.side==='lower'&&pageDoc.spread.alignToBody" class="meta">Мерьте от края тетради, который упирается в корпус, до середины красной линии. Включите выступ обложки.</p>
        <CellMeasurements v-if="doc.format==='notebook'&&(doc.ruling==='grid'||doc.ruling==='dots')" :doc="doc" :width="notebookSize(pageDoc).w" :side="notebookSide(doc,pageIndex)" @change="cellGrid=>updatePaper({cellGrid})"/>
        </div></details>
        <p v-if="measurementError" role="alert" class="warning">{{measurementError}}</p>
        <PaperMargins v-if="!pageGrid(pageDoc)" :doc="doc" :bed="user.bed"/>
        <PrintAlignment v-if="doc.format==='notebook'" :doc="doc" :side="notebookSide(doc,pageIndex)" :profile="paperProfile"/>
        </div>
        <a class="mobile-jump back-to-sheet" href="#sheet-view">К листу</a>
      </section>
      <section v-else class="panel export-panel">
        <label class="field">Что сохранить<select v-model="exportKind" :disabled="exporting">
          <option value="scan">Скан страницы</option><option value="sheet">Штрихи на листе</option><option value="paths">Траектории для плоттера</option>
        </select></label>
        <template v-if="exportKind==='scan'">
          <label class="range-label" for="strength">Дефекты скана <output>{{doc.strength}}%</output></label>
          <input id="strength" v-model.number="doc.strength" type="range" min="0" max="100" step="1">
          <div class="range-ends"><span>Чистый</span><span>Потёртый</span></div>
          <button class="link-btn" @click="doc.scanSeed=randomSeed()">Переложить лист</button>
        </template>
        <template v-else-if="exportKind==='paths'">
          <label class="check"><input v-model="travel" type="checkbox">Показать холостой ход пера</label>
          <button class="link-btn" @click="showBed()">Настроить размещение на столе</button>
        </template>
        <div class="export-actions"><button class="primary" :disabled="!canSave" @click="download()"><Icon name="download"/>Лист {{pageIndex+1}} · {{mode==='scan'?'PNG':'SVG'}}</button>
          <button v-if="pages.count>1" class="quiet" :disabled="!canSave" @click="download(true)">Все листы · {{mode==='scan'?'PDF':'ZIP с SVG'}}</button></div>
        <p role="status" class="meta">{{progress || (exportKind==='scan'?'300 пикселей на дюйм в размере листа.':exportKind==='sheet'?'SVG в размере страницы, в миллиметрах.':'SVG в координатах стола, от угла каретки.')}}</p>
        <p v-if="!doc.text.trim()&&!doc.blocks.length" class="meta">Для экспорта добавьте на лист текст или рисунок.</p>
      </section>
      <p v-if="pages.absent.length" class="warning" role="status">Нет начертаний для {{pages.absent.join(' ')}}.</p>
      <p v-if="pages.issues.length" class="warning" role="status">{{pages.issues[0]}}</p>
      <p v-if="store.saveError||error" class="warning" role="alert">{{store.saveError || error}}</p>
    </aside>
  </div>
</main>
<BedDialog v-if="bedOpen&&store.ready" :doc="doc" :user="user" :pages="pages" :index="pageIndex" :printing="printing" @turn="turnPage" @started="rememberPrint()" @close="bedOpen=false"/>
<BedDialog v-if="browserPrint&&browserPages" :key="browserPrint.document.title" :doc="browserPrint.document" :user="browserPrint.user" :pages="browserPages" :index="browserPage" printing @turn="browserPage=$event" @started="rememberPrint(browserPrint)" @close="browserPrint=undefined"/>
<StudioGuide v-if="guideOpen&&store.ready" :ready-to-print="!!desktop&&canOutput&&!plotter?.busy" @close="closeGuide" @paper="startWithPaper" @print="closeGuide();showBed(true)"/>
<ProfilePanel v-if="profileView&&store.ready" :initial="profileView" @close="profileView=null" @tour="profileView=null;guideOpen=true"/>
</template>
