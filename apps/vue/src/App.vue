<script setup lang="ts">
import {computed,reactive,ref,shallowRef,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import DesignSwitch from './components/DesignSwitch.vue'
import {useLocalOption} from './data/local-option'
import {useStudio} from './data/store'
import {randomSeed,type Mode,type Alignment,type LetterDocument,type NotebookFrame,type NotebookPaper,type Records} from './data/model'
import {engine} from './handwriting/engine'
import {editText} from './data/paragraphs'
import {asBlob,notebookSize,rulingStep,size,typeset} from './rendering/pages'
import {basename,png,saveBlob,exportBook,vectorPage} from './rendering/exports'
import SheetPreview from './editor/SheetPreview.vue'
import {useSheetZoom} from './editor/zoom'
import HandwritingSize from './editor/HandwritingSize.vue'
import StudioGuide from './editor/StudioGuide.vue'
import LetterChoices from './handwriting/LetterChoices.vue'
import ProfilePanel,{type ProfileView} from './handwriting/ProfilePanel.vue'
import StylePicker from './handwriting/StylePicker.vue'
import Icon from './components/Icon.vue'
import BlockEditor from './editor/BlockEditor.vue'
import {createEditHistory} from './editor/history'
import {listenForImagePaste} from './editor/image/clipboard'
import PaperMargins from './editor/PaperMargins.vue'
import CellMeasurements from './editor/CellMeasurements.vue'
import FirstNotebookPage from './editor/FirstNotebookPage.vue'
import PrintAlignment from './editor/PrintAlignment.vue'
import NotebookProfiles from './editor/NotebookProfiles.vue'
import {placeSpread} from './plotter/notebook-layout'
import {a4BodyPlacement,a4GridPlacement,isA4BodyPlacement,notebookPlacement,defaultBed,centered,paperTopReach,printableArea} from './plotter/bed'
import {applyPaper,newPaper,notebookSide,paperKind,pageGrid,redMargin,selectedNotebook,snapshotPaper,type PaperKind,type PageSide} from './data/notebook-paper'
import BedDialog from './plotter/BedDialog.vue'
import DocumentFiles from './editor/DocumentFiles.vue'
import StudioLibrary,{type LibraryView} from './editor/StudioLibrary.vue'
import PrintAction from './plotter/PrintAction.vue'
import PrintStatus from './plotter/PrintStatus.vue'
import {usePrintArchive} from './plotter/print-archive'
import {desktop,observePlotter,plotter,dismissedPlotterRun} from './plotter/desktop'
import {readDocumentFile} from './data/document-file'

const store=useStudio(), doc=store.state.document, user=store.state.user, handwriting=store.state.handwriting
const exportOptions=[
  {id:'scan',name:'Скан бумаги',format:'PNG · PDF'},
  {id:'sheet',name:'Штрихи на листе',format:'SVG'},
  {id:'paths',name:'Траектории на столе',format:'SVG'},
] as const
const toolsExpanded=ref(false)
const compactLayout=window.matchMedia('(max-width:780px)')
const compact=ref(compactLayout.matches)
function resizeLayout(){compact.value=compactLayout.matches}
onMounted(()=>compactLayout.addEventListener('change',resizeLayout))
onBeforeUnmount(()=>compactLayout.removeEventListener('change',resizeLayout))
const toolsVisible=computed(()=>!compact.value||toolsExpanded.value)
const editing=ref(true), exportKind=ref<typeof exportOptions[number]['id']>('scan'), travel=ref(true)
const mode=computed<Mode>(()=>editing.value?'write':exportKind.value==='scan'?'scan':'plot')
const exportMode=computed<Mode>(()=>exportKind.value==='sheet'?'write':mode.value)
const firstVisit=ref(false)
const newDesign=useLocalOption('plottery.new-design')
watch(newDesign,value=>{document.documentElement.dataset.design=value?'studio':'classic'},{immediate:true})
const profileView=ref<ProfileView|null>(null), current=ref(0), selected=ref(''), guideOpen=ref(false)
const styleSource=ref<'editor'|'welcome'|null>(null)
const libraryView=ref<LibraryView|null>(null)
const tool=ref<'text'|'blocks'|'paper'>('text'), blockId=ref(''), partId=ref('')
const {zoomed,toggleZoom}=useSheetZoom(compact,()=>!editing.value?'export':tool.value==='paper'?'paper':'edit')
const bedOpen=ref(false)
const printing=ref(false)
const singlePage=ref(false)
function showBed(print=false,single=false){
  singlePage.value=single
  printing.value=print
  bedOpen.value=true
}
const stopObserving=observePlotter()
onBeforeUnmount(stopObserving)
const browserPrint=shallowRef<ReturnType<typeof readDocumentFile>>(),browserPage=ref(0)
const lastPrintSource=shallowRef<ReturnType<typeof readDocumentFile>>()
const trackPrint=usePrintArchive()
const localPrinting=shallowRef<{id:LetterDocument['id'];before:number;page:number}>()
const printLocked=computed(()=>!!localPrinting.value&&localPrinting.value.id===doc.id)
let requestedPrintRecords=''
function requestCurrentPrint(job:string,speed:'standard'|'fast') {
  localPrinting.value={id:doc.id,before:plotter.value?.run??0,page:pageIndex.value+1}
  requestedPrintRecords=JSON.stringify(store.state)
  void trackPrint(job,speed)
}
watch(plotter,status=>{
  const job=localPrinting.value
  if(job&&status&&status.run>job.before&&!status.busy)localPrinting.value=undefined
},{flush:'sync'})
let printedEditorRecords=''
function rememberPrint(source?:ReturnType<typeof readDocumentFile>){
  lastPrintSource.value=source
  printedEditorRecords=source?'':requestedPrintRecords
  requestedPrintRecords=''
}
function showPrintHistory(){
  bedOpen.value=false
  browserPrint.value=undefined
  openLibrary('prints')
}
function resumePrint(){
  returnToEditor()
  const index=(plotter.value?.page??1)-1
  const saved=lastPrintSource.value??(printedEditorRecords&&printedEditorRecords!==JSON.stringify(store.state)
    ?reactive(JSON.parse(printedEditorRecords) as ReturnType<typeof readDocumentFile>):undefined)
  singlePage.value=!!plotter.value?.singlePage
  if(saved){
    browserPrint.value=saved
    browserPage.value=index
  }else{
    turnPage(index)
    showBed(true,singlePage.value)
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
    bedOpen.value=false;guideOpen.value=false;styleSource.value=null;libraryView.value=null
    if(plotter.value?.phase==='print'&&!plotter.value.busy)dismissedPlotterRun.value=plotter.value.run
    browserPrint.value=reactive(records)
    const request=JSON.parse(raw)
    singlePage.value=request.singlePage===true
    browserPage.value=Math.min(Math.max(0,Number(request.page)||0),browserPages.value!.count-1)
  } catch(e){browserPrint.value=undefined;error.value=String(e)}
}
let stopInbox:(()=>void)|undefined
onMounted(()=>{
  if(!desktop)return
  stopInbox=window.runtime!.EventsOn('plotter:browser-print',receiveBrowserPrint)
  void receiveBrowserPrint()
})
onBeforeUnmount(()=>stopInbox?.())
async function printCurrent(scope:'document'|'page') {
  const single=scope==='page'
  const index=single?pageIndex.value:0
  if(desktop){
    if(plotter.value?.busy){resumePrint();return}
    if(plotter.value?.phase==='print')dismissedPlotterRun.value=plotter.value.run
    turnPage(index)
    showBed(true,single)
    return
  }
  if(sendingPrint.value)return
  sendingPrint.value=true;printProblem.value='';printNotice.value=''
  try {
    const response=await fetch('/api/desktop-print',{method:'POST',headers:{'Content-Type':'application/json','X-Plottery-Print':'1'},
      body:JSON.stringify({format:'plottery-document',version:1,records:store.state,page:index,singlePage:single||undefined})})
    if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Для печати в настольной Plottery выберите «Файл → Импортировать файл».')
    const result=await response.json()
    if(!response.ok)throw Error(result.error)
    printNotice.value='Документ передан в Plottery. Продолжите в открывшемся окне.'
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
const pastedImage=shallowRef<File>()
type HistoryPoint={work:Pick<Records,'document'|'handwriting'>;page:number;caret:typeof range.value}
const history=createEditHistory<HistoryPoint>()
const {canUndo,canRedo}=history
let historyId:string|undefined,historyState='',historyGroup='',restoring=false
watch([()=>store.ready,()=>doc,()=>handwriting],()=>{
  if(!store.ready||restoring)return
  const state=JSON.stringify({document:doc,handwriting})
  if(historyId===doc.id&&state===historyState){historyGroup='';return}
  const point:HistoryPoint={work:JSON.parse(state),page:current.value,caret:{...range.value}}
  if(historyId!==doc.id||!historyState)history.reset(point)
  else history.push(point,historyGroup)
  historyId=doc.id;historyState=state;historyGroup=''
},{deep:true,flush:'post',immediate:true})
function changeText(text:string,inputType:string,afterFigures:boolean) {
  if(printLocked.value||text===doc.text)return
  historyGroup=['insertText','deleteContentBackward','deleteContentForward'].includes(inputType)?inputType:''
  editText(doc,text,afterFigures);selected.value='';pasteHint.value=''
}
async function navigateHistory(redo=false) {
  if(printLocked.value)return
  const point=redo?history.redo():history.undo()
  if(!point)return
  const writing=document.activeElement?.id==='phrase'
  restoring=true;historyGroup='';historyState=JSON.stringify(point.work)
  store.restoreWork(point.work)
  turnPage(point.page)
  if(!doc.blocks.some(block=>block.id===blockId.value)){blockId.value='';partId.value=''}
  selected.value=''
  await nextTick()
  if(writing){
    const {start,end,head}=point.caret
    preview.value?.setWritingRange(head===start?end:start,head)
  }
  restoring=false
}
function editorShortcut(event:KeyboardEvent) {
  if(!store.ready||!editing.value||printLocked.value||libraryView.value||event.defaultPrevented||event.isComposing||
    document.querySelector('dialog[open]')||event.altKey||!(event.ctrlKey||event.metaKey))return
  const target=event.target
  if(target instanceof Element&&!target.matches('#phrase,.work-title')&&target.closest('input,textarea,[contenteditable=true]'))return
  const key=event.key.toLowerCase(),z=key==='z'||event.code==='KeyZ',y=key==='y'||event.code==='KeyY'
  if(!z&&!y)return
  event.preventDefault()
  void navigateHistory(y||event.shiftKey)
}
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
const handExample=computed(()=>engine.render('Мой почерк',renderHand.value).page.outerHTML)
const handName=computed(()=>store.activeSavedHand?.name??engine.families[handwriting.hand.family??'']?.name??engine.families.round.name)
const selectedText=computed(()=>styleSource.value==='editor'&&!libraryView.value?doc.text.slice(range.value.start,range.value.end):'')
const pages=computed(()=>typeset(doc,renderHand.value,user.bed))
const pageIndex=computed(()=>Math.min(Math.max(0,current.value),pages.value.count-1))
watch(()=>pages.value.count,n=>{current.value=Math.min(current.value,n-1)})
const canOutput=computed(()=>(!!doc.text.trim() || !!doc.blocks.length) && !pages.value.absent.length && !pages.value.issues.length)
const canSave=computed(()=>canOutput.value&&!exporting.value&&(mode.value!=='scan'||!!scan.value))
const pageDoc=computed(()=>pages.value.paper(pageIndex.value))
const sheetSize=computed(()=>size(pageDoc.value))
const paperProfile=computed(()=>selectedNotebook(doc,user.notebooks))
const paperKinds=[
  {id:'a4',name:'Лист A4',hint:'210 × 297 мм'},
  {id:'a5',name:'Лист A5',hint:'148 × 210 мм'},
  {id:'notebook',name:'Обычная тетрадь',hint:'Разворот боком'},
  {id:'a4-notebook',name:'Тетрадь A4',hint:'Одна страница на сетке'}
] as const
const activePaper=computed(()=>paperKind(doc))
const paperName=computed(()=>paperProfile.value?.name??paperKinds.find(kind=>kind.id===activePaper.value)!.name)
const paperDrafts=new Map<PaperKind,{paper:NotebookPaper;profileId?:string;firstSide?:PageSide}>()
const a4Placement=computed(()=>{
  const p=pageDoc.value.bedPlacement
  if(!p||isA4BodyPlacement(p))return 'body'
  return !p.rotated&&p.x===0&&p.y===0?'grid':'custom'
})
function setA4Placement(event:Event) {
  const value=(event.target as HTMLSelectElement).value
  doc.bedPlacement={...(value==='body'?a4BodyPlacement:a4GridPlacement)}
}
const sheetReach=computed(()=>printableArea(sheetSize.value,pageDoc.value.bedPlacement??centered(sheetSize.value),user.bed??defaultBed,paperTopReach(pageDoc.value.format)))
const reachSize=computed(()=>[sheetReach.value.w,sheetReach.value.h].map(value=>value.toLocaleString('ru-RU',{maximumFractionDigits:1})).join(' × '))
const outsideReach=computed(()=>{
  const {x,y,w,h}=sheetReach.value,sheet=sheetSize.value
  const insets={сверху:y,слева:x,справа:sheet.w-x-w,снизу:sheet.h-y-h}
  return Object.entries(insets).filter(([,mm])=>mm>.05)
    .map(([edge,mm])=>edge+' '+mm.toLocaleString('ru-RU',{maximumFractionDigits:1})+' мм').join(', ')
})
const firstSide=computed(()=>notebookSide(doc,0))
const rulings={ruled:'Линейка',narrow:'Узкая линейка 6 мм',grid:'Клетка',dots:'Точки',plain:'Чистый лист'}
const measurementError=ref('')
const frameEdges={top:'Сверху',bottom:'Снизу',inner:'У сгиба',outer:'У наружного края'}
function changeFrame(edge:keyof NotebookFrame,event:Event) {
  const input=event.target as HTMLInputElement
  if(input.validity.valid&&Number.isFinite(input.valueAsNumber))doc.frame={...doc.frame,[edge]:input.valueAsNumber}
  input.value=String(doc.frame?.[edge]??0)
}
function selectPaper(kind:PaperKind,startNew=false) {
  if(!startNew){
    if(kind===activePaper.value)return
    paperDrafts.set(activePaper.value,{paper:snapshotPaper(doc),profileId:doc.notebookProfileId,firstSide:doc.firstPageSide})
  }
  const draft=startNew?undefined:paperDrafts.get(kind)
  const format=kind==='a4-notebook'?'notebook':kind
  applyPaper(doc,draft?.paper??newPaper(kind),draft?.profileId,format)
  doc.firstPageSide=format==='notebook'?(draft?draft.firstSide:'left'):undefined
  measurementError.value=''
  turnPage(0)
}
function changeOrientation(event:Event) {
  updatePaper({orientation:(event.target as HTMLSelectElement).value as LetterDocument['orientation'],bedPlacement:undefined,spread:undefined})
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
  return true
}
function alignRightGrid(cellGrid:NonNullable<LetterDocument['cellGrid']>) {
  const profile=paperProfile.value
  if(updatePaper({cellGrid})&&profile)profile.paper.cellGrid={...cellGrid}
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
let stopImagePaste:(()=>void)|undefined
onMounted(()=>{
  stopImagePaste=listenForImagePaste(document,event=>{
    if(!store.ready||!editing.value||printLocked.value||libraryView.value||document.querySelector('dialog[open]'))return false
    const target=event.target
    return !(target instanceof Element)||target.id==='phrase'||!target.closest('input,textarea,[contenteditable=true]')
  },file=>{
    tool.value='blocks';toolsExpanded.value=true;pastedImage.value=file
  },message=>{pasteHint.value=message})
})
onBeforeUnmount(()=>stopImagePaste?.())
onMounted(()=>document.addEventListener('keydown',editorShortcut))
onBeforeUnmount(()=>document.removeEventListener('keydown',editorShortcut))
watch(()=>store.ready,ready=>{if(ready&&!user.onboarded&&!browserPrint.value){
  firstVisit.value=true
  guideOpen.value=true
}})
watch(()=>user.theme,theme=>{
  document.documentElement.dataset.theme=theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='tide'?'#10212d':'#fafbf9')
},{immediate:true})
function showExport() {
  editing.value=false;selected.value='';error.value='';progress.value=''
  if(compact.value)void nextTick(()=>document.querySelector('.export-panel')?.scrollIntoView())
}
watch([exportKind,pageIndex],()=>{if(!exporting.value)progress.value=''})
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
  blockId.value=id;tool.value='blocks';toolsExpanded.value=true;selected.value=''
}
function chooseTool(id:typeof tool.value) {
  if(compact.value&&tool.value===id&&toolsExpanded.value){toolsExpanded.value=false;return}
  tool.value=id
  toolsExpanded.value=true
  if(id==='blocks' && !blockId.value && doc.blocks.length) {
    selectBlock(doc.blocks[0].id);locateBlock(doc.blocks[0].id)
  }
}
async function selectLetter(){
  tool.value='text'
  toolsExpanded.value=true
  selected.value=selected.value===caretLetter.value?'':caretLetter.value
  if(compact.value){
    await nextTick()
    document.getElementById('editor-tools')?.scrollIntoView()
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
  guideOpen.value=false;firstVisit.value=false;user.onboarded=true
}
function applyStyle(value:Records['handwriting']) {
  if(printLocked.value)return
  store.activateHand(value)
  styleSource.value=null
}
function openLibrary(view:LibraryView) {
  profileView.value=null;libraryView.value=view
  if(view!=='hands')void store.syncDocument().catch(()=>{})
}
function returnToEditor() {
  libraryView.value=null;editing.value=true
}
function chooseHandwriting() {
  if(printLocked.value)return
  profileView.value=null;styleSource.value='editor'
}
async function startBlank() {
  closeGuide()
  try {
    await store.newDocument()
    await onDocumentCreated()
  } catch { error.value='Не удалось создать документ. Попробуйте ещё раз в разделе «Мои документы».' }
}
async function startWithPaper() {
  closeGuide();await openPaper()
}
async function openPaper() {
  if(printLocked.value)return
  returnToEditor();tool.value='paper';toolsExpanded.value=true
  await nextTick()
  document.querySelector<HTMLButtonElement>('#paper-types [aria-pressed="true"]')?.focus()
  document.getElementById('editor-tools')?.scrollIntoView({block:'nearest'})
}
function onDocumentOpened() {
  returnToEditor()
  paperDrafts.clear();toolsExpanded.value=false
  printNotice.value='';printProblem.value='';error.value='';pasteHint.value=''
  hasCaret.value=false;range.value={start:0,end:0,head:0}
  measurementError.value=''
  editing.value=true;tool.value='text';current.value=0;blockId.value='';partId.value='';selected.value=''
}
async function onDocumentCreated() {
  onDocumentOpened()
  await nextTick()
  preview.value?.focusWriting()
}
function openLibraryCopy(index:number) {
  onDocumentOpened()
  turnPage(index)
}
function turnPage(value:number) {if(Number.isFinite(value)) current.value=Math.min(pages.value.count-1,Math.max(0,Math.floor(value)))}
async function navigatePage(value:number){
  turnPage(value)
  await nextTick()
  const view=document.getElementById('sheet-view')
  const board=view?.querySelector('.board')
  if(board)board.scrollLeft=0
  if(view&&view.getBoundingClientRect().top<0)view.scrollIntoView({block:'start'})
}
async function download(all=false) {
  if(!canSave.value) return
  exporting.value=true; error.value='';progress.value=''
  let saved=false
  try {
    if(all) {
      const snapshot=JSON.parse(JSON.stringify(doc)), hand=JSON.parse(JSON.stringify(renderHand.value))
      const layout=typeset(snapshot,hand,user.bed)
      saved=await exportBook(layout,snapshot,exportMode.value,user.theme,n=>{progress.value='Подготовка '+n+' из '+layout.count},user.bed&&JSON.parse(JSON.stringify(user.bed)))
    } else {
      const isScan=mode.value==='scan', index=pageIndex.value
      const filename=basename(doc)+'-'+String(index+1).padStart(3,'0')+(isScan?'.png':'.svg')
      const blob=isScan?await png(scan.value!):asBlob(vectorPage(pages.value,index,pageDoc.value,exportMode.value,user.theme,user.bed))
      saved=await saveBlob(blob,filename)
    }
    progress.value=saved?(desktop?'Файл сохранён.':'Файл передан браузеру для скачивания.'):'Сохранение отменено.'
  } catch (e) { progress.value='';error.value=e instanceof Error?e.message:'Экспорт не завершился. Попробуйте сохранить лист отдельно.' }
  finally {exporting.value=false}
}
</script>
<template>
<header class="topbar"><div class="top-inner">
  <a class="brand" href="#" @click.prevent="returnToEditor" aria-label="Plottery, редактор"><svg viewBox="0 0 48 40" aria-hidden="true"><defs><linearGradient id="brand-ink"><stop stop-color="var(--start)"/><stop offset="1" stop-color="var(--end)"/></linearGradient></defs><path d="M4 28C9 29 15 17 20 10C25 3 28 5 24 13L16 29C14 34 18 34 22 28C26 22 29 15 31 16C34 17 26 29 31 28Q34 27 37 23Q37 28 44 23"/></svg>Plottery</a>
  <div class="file-tools"><button class="quiet" :disabled="!store.ready" :aria-current="libraryView==='documents'||libraryView==='prints'?'page':undefined" @click="openLibrary('documents')"><Icon name="page"/>Мои документы</button></div>
  <div class="user-tools">
    <DesignSwitch v-model="newDesign"/>
    <button class="guide-trigger" aria-label="Как начать" title="Как начать" @click="guideOpen=true" :disabled="!store.ready||printLocked"><Icon name="help"/><span>Как начать</span></button>
    <button class="icon-button" :aria-label="user.theme==='tide'?'Светлая тема Абрикос':'Тёмная тема Прилив'" :title="user.theme==='tide'?'Включить Абрикос':'Включить Прилив'" @click="user.theme=user.theme==='tide'?'apricot':'tide'"><Icon :name="user.theme==='tide'?'sun':'moon'"/></button>
    <button class="user-button" aria-label="Профиль" @click="profileView='profile'"><Icon name="user"/><span>{{user.name || 'Профиль'}}</span></button>
  </div>
</div></header>
<div v-if="desktop&&!bedOpen&&!browserPrint" class="status-strip">
  <PrintStatus compact @resume="resumePrint"/>
</div>
<main v-if="store.ready&&!libraryView">
  <header class="work-head">
    <div class="work-heading">
      <h1 v-if="editing"><input v-model="doc.title" class="work-title" :readonly="printLocked" aria-label="Название документа" placeholder="Без названия" maxlength="100"></h1>
      <h1 v-else>Экспорт документа</h1>
      <div v-if="editing" class="working-details">
        <button class="paper-shortcut" :disabled="printLocked" aria-label="Выбрать бумагу" @click="openPaper"><Icon name="page"/>{{paperName}} · {{rulings[doc.ruling]}}<span aria-hidden="true">⌄</span></button>
        <span class="meta">{{store.documentSaveError?'Проверьте сохранение':store.documentSaving?'Сохраняем…':'Сохранено'}}</span>
        <DocumentFiles v-if="!printLocked" @opened="onDocumentOpened"/>
      </div>
      <p v-else>{{doc.title || 'Без названия'}}</p>
    </div>
    <div v-if="editing" class="document-actions">
      <button class="quiet" :disabled="printLocked" @click="showExport"><Icon name="download"/>Экспорт</button>
      <PrintAction :index="pageIndex" :count="pages.count" :busy="!!plotter?.busy"
        :disabled="sendingPrint||(!desktop&&!canOutput)" @resume="resumePrint" @choose="printCurrent"/>
    </div>
    <button v-else class="quiet" :disabled="exporting" @click="editing=true"><Icon name="back"/>К редактору</button>
  </header>

  <p v-if="printLocked" class="meta" role="status">Печатается страница {{localPrinting?.page}}. Редактирование будет доступно после завершения или остановки.</p>
  <p v-if="printProblem" role="alert" class="warning">{{printProblem}}</p>
  <p v-else-if="printNotice||sendingPrint" role="status" class="meta">{{sendingPrint?'Открываем страницу в Plottery…':printNotice}}</p>
  <div class="workspace">
    <section id="sheet-view" class="preview" :class="{zoomed}">
      <div v-if="editing&&!printLocked" class="writing-toolbar">
        <div class="alignment-buttons history-buttons" role="group" aria-label="История правок">
          <button :disabled="!canUndo" aria-label="Отменить правку" title="Отменить · Ctrl+Z" aria-keyshortcuts="Control+Z Meta+Z" @mousedown.prevent @click="navigateHistory()"><Icon name="undo"/></button>
          <button :disabled="!canRedo" aria-label="Повторить правку" title="Повторить · Ctrl+Y или Ctrl+Shift+Z" aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" @mousedown.prevent @click="navigateHistory(true)"><Icon name="redo"/></button>
        </div>
        <div class="alignment-buttons" role="group" aria-label="Выравнивание абзаца"><button v-for="a of alignments" :key="a.id" :aria-label="a.name" :title="a.name" :aria-pressed="alignment===a.id" @mousedown.prevent @click="align(a.id)"><svg viewBox="0 0 20 20" aria-hidden="true"><path :d="a.lines"/></svg></button></div>
        <button class="glyph-action" @mousedown.prevent @click="clipboardPaste">Вставить текст</button>
        <button v-if="hasCaret&&caretLetter&&!blockId" class="glyph-action" @mousedown.prevent @click="selectLetter">Начертание «{{caretLetter}}»</button>
        <button v-if="!hasCaret&&doc.text&&!compact" class="glyph-action start-writing" @click="preview?.focusWriting()">Писать на листе</button>
        <span v-if="pasteHint" class="meta" role="status">{{pasteHint}}</span>
      </div>
      <div class="sheet-navigation">
        <div v-if="pages.count>1" class="pager" aria-label="Навигация по страницам">
          <button :disabled="!pageIndex" aria-label="Предыдущая страница" @click="navigatePage(pageIndex-1)"><Icon name="back"/></button>
          <label>Стр. <input aria-label="Номер страницы" type="number" :value="pageIndex+1" min="1" :max="pages.count" @change="navigatePage(Number(($event.target as HTMLInputElement).value)-1); ($event.target as HTMLInputElement).value=String(pageIndex+1)"> из {{pages.count}}</label>
          <button :disabled="pageIndex>=pages.count-1" aria-label="Следующая страница" @click="navigatePage(pageIndex+1)"><Icon name="next"/></button>
        </div>
        <span class="sheet-description">{{doc.format==='notebook'?(notebookSide(doc,pageIndex)==='left'?'Левая страница · ':'Правая страница · '):''}}{{sheetSize.w}} × {{sheetSize.h}} мм</span>
        <button class="zoom-control" :aria-pressed="zoomed" @click="toggleZoom">{{zoomed?'Лист целиком':compact?'Увеличить':'По ширине окна'}}</button>
        <a v-if="!editing" class="mobile-jump" href="#export-tools">К экспорту</a>
      </div>
      <SheetPreview ref="preview" :pages="pages" :index="pageIndex" :doc="pageDoc" :mode="mode" :theme="user.theme" :read-only="printLocked" :printable="editing&&tool==='paper'?sheetReach:undefined" :artwork="!editing&&exportKind==='sheet'" :travel="travel&&exportKind==='paths'" :selection="tool==='blocks'&&!printLocked?blockId:''" :part="partId" @select="selectBlock" @move="moveNode" @place="placeBlock" @turn="turnPage" @edit="changeText" @activate="startWriting" @range="(start,end,head)=>{range={start,end,head}}" @scan="scan=$event"/>
    </section>
    <aside>
      <section class="panel editor-panel" :class="{collapsed:!toolsVisible}" v-if="editing&&!printLocked" id="editor-tools" aria-label="Инструменты редактора">
        <div class="section-switch editor-tabs" role="group" aria-label="Инструменты"><button v-for="t in tools" :id="t.id+'-tool'" :key="t.id" :aria-pressed="toolsVisible&&tool===t.id" :aria-expanded="compact?toolsVisible&&tool===t.id:undefined" @click="chooseTool(t.id)"><Icon :name="t.icon"/>{{t.name}}</button></div>
        <div v-show="toolsVisible">
        <section v-if="tool==='text'" class="text-settings">
          <fieldset>
            <legend>Почерк всего документа</legend>
            <div v-if="newDesign" class="hand-example" aria-hidden="true" v-html="handExample"/>
            <div class="handwriting-choice">
              <span>{{handName}}</span>
              <button class="quiet" @click="chooseHandwriting">Подобрать почерк</button>
            </div>
            <button class="link-btn saved-hands" @click="openLibrary('hands')">Мой почерк</button>
            <p class="meta">Сохраните стиль или нарисуйте свои буквы.</p>
          </fieldset>
          <HandwritingSize :doc="doc"/>
          <fieldset><legend>Цвет в файле</legend><div class="ink-bar"><button v-for="(label,key) in inks" :key="key" :data-ink="key" :aria-pressed="doc.ink===key" @click="doc.ink=key"><i></i>{{label}}</button></div></fieldset>
          <LetterChoices v-if="selected" :letter="selected" :hand="renderHand" :own="store.drawings[selected]" @choose="pick"/>
        </section>
        <BlockEditor v-else-if="tool==='blocks'" v-model="doc.blocks" v-model:selection="blockId" v-model:part="partId" :text="doc.text" :pages="pages" :insert-after="insertAfter" :image-paste="pastedImage" @image-received="pastedImage=undefined" @locate="locateBlock"/>
        <div v-else class="paper-settings">
          <fieldset id="paper-types"><legend>Бумага документа</legend>
            <div class="paper-type-options">
              <button v-for="kind in paperKinds" :key="kind.id" :aria-pressed="activePaper===kind.id" @click="selectPaper(kind.id)">
                <i class="paper-type-preview" :data-kind="kind.id" aria-hidden="true"/>
                <span><strong>{{kind.name}}</strong><small>{{kind.hint}}</small></span>
              </button>
            </div>
          </fieldset>
          <NotebookProfiles v-if="doc.format==='notebook'" :key="activePaper" :doc="doc" :user="user" @new="selectPaper(activePaper,true)" @change="turnPage(0)">
            <p v-if="doc.notebookLayout==='upright'" class="paper-purpose">Активная страница лежит на сетке, вторая — на опоре вровень со столом.</p>
            <FirstNotebookPage :doc="doc" :bed="user.bed" @change="turnPage(0)"/>
            <details v-if="paperProfile" class="paper-section">
              <summary>Замеры тетради <small>{{sheetSize.w}} × {{sheetSize.h}} мм</small></summary>
              <div class="paper-section-body">
                <p>{{rulings[doc.ruling]}}<template v-if="pageGrid(pageDoc)"> · {{pageGrid(pageDoc)!.width}} × {{pageGrid(pageDoc)!.height}} мм</template><template v-else-if="doc.ruling==='ruled'"> · {{rulingStep(doc)}} мм</template></p>
                <p>Красное поле на {{notebookSide(doc,pageIndex)==='left'?'левой':'правой'}} странице · {{redMargin(pageDoc,notebookSide(doc,pageIndex))}} мм от наружного края</p>
                <CellMeasurements v-if="pageGrid(pageDoc)" :doc="doc" :width="notebookSize(pageDoc).w" :side="notebookSide(doc,pageIndex)" readonly @align="alignRightGrid"/>
              </div>
            </details>
            <details v-else class="paper-section" open>
              <summary>Размер и разлиновка</summary>
              <div class="paper-section-body">
                <div class="dimension-pair">
                  <label class="field">Ширина страницы, мм<input type="number" min="40" max="500" step=".01" :value="notebookSize(pageDoc).w" @change="setMeasurement('w',$event)"></label>
                  <label class="field">Высота страницы, мм<input type="number" min="40" max="500" step=".01" :value="notebookSize(pageDoc).h" @change="setMeasurement('h',$event)"></label>
                </div>
                <label class="field">Разлиновка<select :value="doc.ruling" @change="updatePaper({ruling:($event.target as HTMLSelectElement).value as LetterDocument['ruling']})"><option v-for="(label,key) in rulings" :key="key" :value="key">{{label}}</option></select></label>
                <label v-if="doc.ruling==='ruled'" class="field">Шаг линейки, мм<input type="number" min="3" max="20" step=".1" :value="rulingStep(doc)" @change="setMeasurement('pitch',$event)"></label>
                <label v-if="doc.notebookLayout!=='upright'" class="field">Ориентация страницы<select :value="doc.orientation" @change="changeOrientation"><option value="portrait">Книжная</option><option value="landscape">Альбомная</option></select></label>
              </div>
            </details>
            <details v-if="doc.notebookLayout==='upright'" class="paper-section">
              <summary>Рамка страницы</summary>
              <div class="paper-section-body">
                <p class="meta">Отступ от края страницы до начала разлиновки.</p>
                <div class="dimension-pair"><label v-for="(label,edge) in frameEdges" :key="edge" class="field">{{label}}, мм<input type="number" min="0" max="200" step=".1" :value="doc.frame?.[edge]??0" :disabled="!!paperProfile" @change="changeFrame(edge,$event)"></label></div>
              </div>
            </details>
            <details v-if="!paperProfile" class="paper-section">
              <summary>{{pageGrid(pageDoc)?'Клетка и красное поле':'Красное поле'}}</summary>
              <div class="paper-section-body">
                <label class="field">От наружного края до красной линии, мм<input type="number" min="0" :max="Math.max(0,sheetSize.w-26)" step=".1" :value="redMargin(pageDoc,notebookSide(doc,pageIndex))" @change="changeRedMargin"></label>
                <p class="meta">Без красной линии укажите 0 мм.<template v-if="pageDoc.spread?.side==='lower'&&pageDoc.spread.alignToBody"> При замере от корпуса учтите выступ обложки.</template></p>
                <CellMeasurements v-if="doc.ruling==='grid'||doc.ruling==='dots'" :doc="doc" :width="notebookSize(pageDoc).w" :side="notebookSide(doc,pageIndex)" @change="cellGrid=>updatePaper({cellGrid})" @align="alignRightGrid"/>
              </div>
            </details>
          </NotebookProfiles>
          <template v-else>
            <div class="dimension-pair sheet-options">
              <label class="field">Ориентация<select :value="doc.orientation" @change="changeOrientation"><option value="portrait">Книжная</option><option value="landscape">Альбомная</option></select></label>
              <label class="field">Разлиновка<select :value="doc.ruling" @change="updatePaper({ruling:($event.target as HTMLSelectElement).value as LetterDocument['ruling']})"><option v-for="(label,key) in rulings" :key="key" :value="key">{{label}}</option></select></label>
            </div>
            <label v-if="doc.format==='a4'&&doc.orientation==='portrait'" class="field">Укладка A4<select :value="a4Placement" @change="setA4Placement">
              <option value="body">До упора в нижний край корпуса</option><option value="grid">От верхнего левого угла сетки</option>
              <option v-if="a4Placement==='custom'" value="custom" disabled>По своим замерам</option>
            </select></label>
            <label v-if="doc.ruling==='ruled'" class="field">Шаг линейки, мм<input type="number" min="3" max="20" step=".1" :value="rulingStep(doc)" @change="setMeasurement('pitch',$event)"></label>
          </template>
          <section class="paper-reach" aria-label="Рабочая область плоттера">
            <p class="paper-reach-heading"><strong>Рабочая область</strong><span>{{reachSize}} мм</span></p>
            <p v-if="pageDoc.placementIssue" class="warning">{{pageDoc.placementIssue}}</p>
            <p v-else-if="outsideReach" class="meta">Перо не дойдёт до серых зон ({{outsideReach}}). Строки подстроятся автоматически.</p>
            <p v-else class="meta">Лист в пределах рабочего хода пера.</p>

            <button class="link-btn" @click="showBed()">Размещение на столе</button>
          </section>
          <p v-if="measurementError" role="alert" class="warning">{{measurementError}}</p>
          <PaperMargins v-if="!pageGrid(pageDoc)" :key="activePaper" :doc="doc" :bed="user.bed" :effective="pageDoc.margins" :open="doc.format!=='notebook'"/>
          <PrintAlignment v-if="doc.format==='notebook'" :doc="doc" :side="notebookSide(doc,pageIndex)" :profile="paperProfile"/>
        </div>
        <button class="mobile-jump back-to-sheet" @click="toolsExpanded=false">Свернуть инструменты</button>
        </div>
      </section>
      <section v-else-if="!editing" id="export-tools" class="panel export-panel">
        <fieldset class="export-options">
          <legend>Что сохранить</legend>
          <button v-for="option of exportOptions" :key="option.id" :disabled="exporting" :aria-pressed="exportKind===option.id" @click="exportKind=option.id">
            <span>{{option.name}}</span><small>{{option.format}}</small>
          </button>
        </fieldset>
        <template v-if="exportKind==='scan'">
          <label class="range-label" for="strength">Эффект сканирования <output>{{doc.strength}}%</output></label>
          <input id="strength" v-model.number="doc.strength" type="range" min="0" max="100" step="1">
          <div class="range-ends"><span>Чистый</span><span>Потёртый</span></div>
          <button class="link-btn" @click="doc.scanSeed=randomSeed()">Другой вариант скана</button>
        </template>
        <template v-else-if="exportKind==='paths'">
          <label class="check"><input v-model="travel" type="checkbox">Показать холостой ход пера</label>
          <button class="link-btn" @click="showBed()">Настроить размещение на столе</button>
        </template>
        <div class="export-actions"><button class="primary" :disabled="!canSave" @click="download()"><Icon name="download"/>Лист {{pageIndex+1}} · {{mode==='scan'?'PNG':'SVG'}}</button>
          <button v-if="mode==='scan'||pages.count>1" class="quiet" :disabled="!canSave" @click="download(true)">{{pages.count>1?'Все страницы':'Документ'}} · {{mode==='scan'?'PDF':'ZIP с SVG'}}</button></div>
        <p role="status" class="meta">{{progress || (exportKind==='scan'?'300 пикселей на дюйм в размере листа.':exportKind==='sheet'?'SVG в размере страницы, в миллиметрах.':'SVG в координатах стола, от угла каретки.')}}</p>
        <a class="mobile-jump back-to-sheet" href="#sheet-view">К листу</a>
        <p v-if="!doc.text.trim()&&!doc.blocks.length" class="meta">Для экспорта добавьте на лист текст или рисунок.</p>
      </section>
      <p v-if="pages.absent.length" class="warning" role="status">Нет начертаний для {{pages.absent.join(' ')}}.</p>
      <p v-if="pages.issues.length" class="warning" role="status">{{pages.issues[0]}}</p>
      <p v-if="store.documentSaveError||store.saveError||error" class="warning" role="alert">{{store.documentSaveError||store.saveError||error}}</p>
    </aside>
  </div>
</main>
<BedDialog :single-page="singlePage" @history="showPrintHistory" v-if="bedOpen&&store.ready" :doc="doc" :user="user" :pages="pages" :index="pageIndex" :printing="printing" @turn="turnPage" @requested="requestCurrentPrint" @started="rememberPrint()" @rejected="localPrinting=undefined" @close="bedOpen=false"/>
<BedDialog :single-page="singlePage" @history="showPrintHistory" v-if="browserPrint&&browserPages" :key="browserPrint.document.title" :doc="browserPrint.document" :user="browserPrint.user" :pages="browserPages" :index="browserPage" printing @turn="browserPage=$event" @requested="(job,speed)=>trackPrint(job,speed,browserPrint)" @started="rememberPrint(browserPrint)" @close="browserPrint=undefined"/>
<StudioGuide v-model:design="newDesign" v-if="guideOpen&&store.ready" @opened="closeGuide();onDocumentOpened()" :first-visit="firstVisit" @create="startBlank" :ready-to-print="!!desktop&&canOutput&&!plotter?.busy" :choosing-handwriting="styleSource==='welcome'" @close="closeGuide" @paper="startWithPaper" @print="closeGuide();returnToEditor();showBed(true)" @handwriting="styleSource='welcome'"/>
<StylePicker v-if="styleSource" :doc="doc" :hand="renderHand" :bed="user.bed" :selection="selectedText" :page-count="pages.count" :welcome="styleSource==='welcome'" @apply="applyStyle" @close="styleSource=null"/>
<StudioLibrary v-if="libraryView" :initial="libraryView" :read-only="printLocked" @close="returnToEditor" @opened="openLibraryCopy" @created="onDocumentCreated" @handwriting="chooseHandwriting" @workshop="profileView=$event"/>
<ProfilePanel v-if="profileView&&store.ready" :initial="profileView" @close="profileView=null" @tour="profileView=null;guideOpen=!printLocked" @handwriting="openLibrary('hands')" @documents="openLibrary('documents')"/>
</template>
