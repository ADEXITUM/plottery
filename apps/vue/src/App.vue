<script setup lang="ts">
import {usePilotGuard} from './pilot/guard'
import type {User} from './pilot/session'
import {documentFile} from './data/document-file'
import Brand from './components/Brand.vue'
import {computed,ref,shallowRef,watch,onMounted,onBeforeUnmount,nextTick} from 'vue'
import {snapshot,useStudio} from './data/store'
import {toggleMark} from './data/paragraphs'
import type {ParagraphStyle} from './data/model'
import {blankState,randomSeed,type Mode,type Alignment,type LetterDocument,type NotebookFrame,type NotebookPaper,type Records,type SavedHand} from './data/model'
import {engine} from './handwriting/engine'
import {asBlob,notebookSize,rulingStep,size,typeset} from './rendering/pages'
import {basename,png,saveBlob,exportBook,vectorPage} from './rendering/exports'
import SheetPreview from './editor/SheetPreview.vue'
import {useSheetZoom} from './editor/zoom'
import HandwritingSize from './editor/HandwritingSize.vue'
import StudioHome from './editor/StudioHome.vue'
import StudioGuide from './editor/StudioGuide.vue'
import StudioUpdate from './editor/StudioUpdate.vue'
import LetterChoices from './handwriting/LetterChoices.vue'
import ProfilePanel from './handwriting/ProfilePanel.vue'
import HandDropdown from './handwriting/HandDropdown.vue'
import StylePicker from './handwriting/StylePicker.vue'
import Icon from './components/Icon.vue'
import BlockEditor from './editor/BlockEditor.vue'
import {useDocumentHistory} from './editor/document-history'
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
import PrintEstimate from './plotter/PrintEstimate.vue'
import PrintAction from './plotter/PrintAction.vue'
import PrintStatus from './plotter/PrintStatus.vue'
import {usePrintSession} from './plotter/print-session'
import {plotter} from './plotter/controller'
import DocumentImport from './editor/document/DocumentImport.vue'
import LectureImport from './editor/LectureImport.vue'
import AddMaterial,{type Action} from './editor/AddMaterial.vue'
import SmartNotes,{type Origin,type NotesDestination} from './editor/SmartNotes.vue'
import TransformSelection from './editor/TransformSelection.vue'
import {parseLecture,looksFormatted,type Lecture} from './editor/lecture'
import PageNavigation from './editor/PageNavigation.vue'

const props=defineProps<{member?:User;transfer?:Records['handwriting']}>()
const guard=usePilotGuard(props.member,computed(()=>!!plotter.value?.busy))
const {reason,sameOwner,checking,refresh,offline}=guard
const store=useStudio(), doc=store.state.document, user=store.state.user, handwriting=store.state.handwriting
const exportOptions=[
  {id:'scan',name:'Скан бумаги',format:'PNG · PDF'},
  {id:'sheet',name:'Штрихи на листе',format:'SVG'},
  {id:'paths',name:'Траектории на столе',format:'SVG'},
] as const
const toolsExpanded=ref(false)
const compactLayout=window.matchMedia('(max-width:780px)')
const compact=ref(compactLayout.matches)
async function leaveStudio(){
  if(plotter.value?.busy)return
  try{await store.syncDocument()}catch{return}
  if(!plotter.value?.busy)location.assign('/?account=pro')
}
function resizeLayout(){compact.value=compactLayout.matches}
onMounted(()=>compactLayout.addEventListener('change',resizeLayout))
onBeforeUnmount(()=>compactLayout.removeEventListener('change',resizeLayout))
const toolsVisible=computed(()=>!compact.value||toolsExpanded.value)
const editing=ref(true), exportKind=ref<typeof exportOptions[number]['id']>('scan'), travel=ref(true)
const mode=computed<Mode>(()=>editing.value?'write':exportKind.value==='scan'?'scan':'plot')
const exportMode=computed<Mode>(()=>exportKind.value==='sheet'?'write':mode.value)
const editorAnchor=['#editor-tools','#sheet-view','#export-tools'].includes(location.hash)
const home=ref(!props.transfer&&!(history.state?.studioEditor??editorAnchor))
const homeDraft=ref(''),homePlain=ref(false)
const startPage=ref<InstanceType<typeof StudioHome>>()
const homeBusy=computed(()=>!!startPage.value?.busy)
function showHome(){
  if(!store.ready||homeBusy.value||exporting.value||printLocked.value||plotter.value?.busy)return
  libraryView.value=null
  home.value=true
  void store.syncDocument().catch(()=>{})
}
watch(home,()=>window.scrollTo(0,0))
const saveProblem=computed(()=>store.documentSaveError||store.saveError)
const editTarget=shallowRef<SavedHand>()
const hideStart=ref(false)
const profileOpen=ref(false), current=ref(0), selected=ref(''), guideOpen=ref(false), guideStep=ref(0)
const styleSource=ref<'editor'|'add'|'welcome'|'photo'|'adjust'|null>(null)
const libraryView=ref<LibraryView|null>(null)
// A reload in the editor or after restoring a library should reopen the active work.
watch(()=>home.value&&!libraryView.value,visible=>{
  history.replaceState({...history.state,studioEditor:!visible},'')
},{immediate:true})
const tool=ref<'text'|'blocks'|'paper'>('text'), blockId=ref(''), partId=ref('')
const {zoomed,toggleZoom}=useSheetZoom(compact,()=>!editing.value?'export':tool.value==='paper'?'paper':'edit')
const {
  bedOpen,printing,singlePage,pageRange,showBed,printCopy,copyPage,copyPages,
  trackPrint,localPrinting,printLocked,requestCurrentPrint,rememberPrint,showPrintHistory,
  resumePrint,printCurrent,editedSincePrint,continueEdited,
}=usePrintSession(()=>pageIndex.value,()=>pages.value.count,turnPage,returnToEditor,()=>openLibrary('prints'))
const tools=[{id:'text',name:'Текст',icon:'pen'},{id:'paper',name:'Бумага',icon:'page'},{id:'blocks',name:'Объекты',icon:'insert'}] as const
const alignments=[
  {id:'left',name:'По левому краю',lines:'M3 4h14M3 8h9M3 12h14M3 16h7'},
  {id:'center',name:'По центру',lines:'M3 4h14M5.5 8h9M3 12h14M6.5 16h7'},
  {id:'right',name:'По правому краю',lines:'M3 4h14M8 8h9M3 12h14M10 16h7'},
  {id:'justify',name:'По ширине',lines:'M3 4h14M3 8h14M3 12h14M3 16h7'},
] as const
const range=ref({start:0,end:0,head:0}),hasCaret=ref(false)
const preview=ref<InstanceType<typeof SheetPreview>>(),pasteHint=ref('')
const pastedImage=shallowRef<File>()
const {canUndo,canRedo,navigateHistory,changeText:recordText,separateEdit}=useDocumentHistory(current,range,{
  active:()=>!home.value&&editing.value&&!printLocked.value&&!libraryView.value,
  restorePage(page){
    turnPage(page)
    if(!doc.blocks.some(block=>block.id===blockId.value)){blockId.value='';partId.value=''}
    selected.value=''
  },
  restoreRange:(anchor,head)=>preview.value?.setWritingRange(anchor,head),
})
function changeText(text:string,inputType:string,afterFigures:boolean) {
  if(printLocked.value||text===doc.text)return
  recordText(text,inputType,afterFigures)
  selected.value='';pasteHint.value=''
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
const paragraphStyle=computed(()=>doc.paragraphStyles?.[paragraphAt(range.value.start)]??{})
function formatParagraph(change:ParagraphStyle){
  const {start,end}=range.value,first=paragraphAt(start),last=paragraphAt(Math.max(start,end-1))
  doc.paragraphStyles=doc.text.split('\n').map((_,i)=>{
    const current=doc.paragraphStyles?.[i]??{}
    return i>=first&&i<=last?{...current,...change}:current
  })
}
function inkActive(kind:'underline'|'accent'){
  const {start,end}=range.value
  return start===end?!!paragraphStyle.value[kind]:!!doc.marks?.some(m=>m.kind===kind&&m.start<=start&&m.end>=end)
}
function markInk(kind:'underline'|'accent'){
  const {start,end}=range.value
  if(start===end)formatParagraph({[kind]:!inkActive(kind)})
  else doc.marks=toggleMark(doc.marks??[],{start,end,kind})
}
function listParagraphs(numbered:boolean){
  const {start,end}=range.value,first=paragraphAt(start),last=paragraphAt(Math.max(start,end-1))
  const rows=doc.text.split('\n'),pattern=numbered?/^\d+[.)]\s+/:/^•\s+/
  const clear=rows.slice(first,last+1).every(s=>!s.trim()||pattern.test(s))
  let n=0
  for(let i=first;i<=last;i++){
    if(!rows[i]?.trim())continue
    const line=rows[i].replace(/^(?:\d+[.)]|•|-)\s+/,'')
    rows[i]=clear?line:(numbered?++n+'. ':'• ')+line
  }
  changeText(rows.join('\n'),'insertReplacementText',false)
  const a=rows.slice(0,first).join('\n').length+Number(first>0),b=rows.slice(0,last+1).join('\n').length
  nextTick(()=>preview.value?.setWritingRange(a,b))
}
function startWriting() {blockId.value='';partId.value='';selected.value='';hasCaret.value=true;pasteHint.value=''}
const lectureDialog=ref<InstanceType<typeof LectureImport>>()
const documents=ref<InstanceType<typeof DocumentImport>>()
const blocksPanel=ref<InstanceType<typeof BlockEditor>>()
const notes=shallowRef<Origin>()
function insertNotes(document:LetterDocument){
  const at=hasCaret.value?range.value.end:doc.text.length
  const before=doc.text.slice(0,at),after=doc.text.slice(at)
  const prefix=before&&!before.endsWith('\n')?'\n':''
  const suffix=after&&!after.startsWith('\n')?'\n':''
  const start=before+prefix,end=start+document.text
  const offset=before.split('\n').filter(row=>row.trim()).length
  const first=start.split('\n').length-1
  changeText(end+suffix+after,'insertReplacementText',false)
  if(document.paragraphStyles||doc.paragraphStyles){
    const count=document.text.split('\n').length
    doc.paragraphStyles=doc.text.split('\n').map((_,i)=>i>=first&&i<first+count
      ?document.paragraphStyles?.[i-first]??{}:doc.paragraphStyles?.[i]??{})
  }
  for(const block of document.blocks)doc.blocks.push({...block,after:offset+(block.after??0)})
  if(document.sources?.length)doc.sources=[...doc.sources??[],...document.sources]
  separateEdit()
  nextTick(()=>{
    preview.value?.focusWriting()
    preview.value?.setWritingRange(end.length,end.length)
  })
}
async function saveNotes(document:LetterDocument,destination:NotesDestination){
  if(printLocked.value)throw Error('Идёт печать')
  if(notes.value?.audio&&!lectureDialog.value?.allowNotes())return
  if(destination==='insert')insertNotes(document)
  else await store.openDocument({...store.state,document})
  if(notes.value?.reader||notes.value?.files)documents.value?.close()
  if(notes.value?.audio)lectureDialog.value?.finish()
  notes.value=undefined
  if(destination==='insert')return
  onDocumentOpened()
  await nextTick()
  if(destination==='print'&&canOutput.value&&!plotter.value?.busy)await printCurrent('document')
}
async function addMaterial(action:Action){
  if(printLocked.value)return
  if(action==='notes'){notes.value={name:''};return}
  if(action==='document')return documents.value?.open()
  if(action==='paste')return clipboardPaste()
  if(action==='text'||action==='speech'||action==='generate')return lectureDialog.value?.open('',action)
  tool.value='blocks';toolsExpanded.value=true;selected.value=''
  await nextTick()
  if(action==='image')blocksPanel.value?.importImage()
  else blocksPanel.value?.add(action)
}
const fragment=ref<{start:number;end:number;source:string;work?:string}>()
function openTransform(){
  const {start,end}=range.value
  fragment.value={start,end,source:doc.text.slice(start,end),work:doc.id}
}
function applyTransform({text,blocks}:Lecture,append:boolean){
  if(!fragment.value||printLocked.value)return
  const {start,end,source,work}=fragment.value
  fragment.value=undefined
  if(doc.id!==work||doc.text.slice(start,end)!==source){
    pasteHint.value='Выделение изменилось. Выберите текст заново.'
    return
  }
  const before=doc.text.slice(0,append?end:start),after=doc.text.slice(end)
  const offset=before.split('\n').filter(p=>p.trim()).length
  const prefix=(append||blocks.length)&&before&&!before.endsWith('\n')?'\n':''
  const suffix=(append||blocks.length)&&after&&!after.startsWith('\n')&&(!prefix||text)?'\n':''
  const insertion=before+prefix+text+suffix
  changeText(insertion+after,'insertReplacementText',false)
  separateEdit()
  for(const block of blocks)doc.blocks.push({...block,after:offset+(block.after??0)})
  nextTick(()=>{
    preview.value?.focusWriting()
    preview.value?.setWritingRange(insertion.length,insertion.length)
    if(blocks.length)pasteHint.value='Объект можно изменить во «Вставках».'
  })
}
function insertLecture({text,blocks,sources}:Lecture){
  if(!preview.value||printLocked.value)return
  const {start,end}=range.value
  const before=doc.text.slice(0,start),after=doc.text.slice(end)
  const offset=before.split('\n').filter(p=>p.trim()).length
  const prefix=(blocks.length||sources?.length)&&before&&!before.endsWith('\n')?'\n':''
  const suffix=(blocks.length||sources?.length)&&after&&!after.startsWith('\n')?'\n':''
  // Closing a native import dialog can reset the textarea caret in Chromium.
  if(sources?.length)preview.value.setWritingRange(start,end)
  if(text||prefix||suffix)preview.value.insertText(prefix+text+suffix)
  separateEdit()
  if(sources)doc.sources=[...doc.sources??[],...sources]
  for(const block of blocks)doc.blocks.push({...block,after:offset+(block.after??0)})
  if(blocks.length)pasteHint.value='Добавлено вставок: '+blocks.length
}
function pasteText(text:string){
  if(!looksFormatted(text)){preview.value?.insertText(text);return}
  try{insertLecture(parseLecture(text))}
  catch{lectureDialog.value?.open(text)}
}
function pasteLecture(event:ClipboardEvent){
  if(event.defaultPrevented||(event.target as HTMLElement)?.id!=='phrase')return
  const text=event.clipboardData?.getData('text/plain')
  if(!text||!looksFormatted(text))return
  event.preventDefault()
  pasteText(text)
}
async function clipboardPaste() {
  const target=preview.value
  if(!target) return
  target.focusWriting()
  try {
    const text=await navigator.clipboard.readText()
    if(text) pasteText(text)
    else pasteHint.value='В буфере обмена нет текста.'
  } catch {pasteHint.value='Используйте команду «Вставить» на клавиатуре или сочетание Ctrl+V / ⌘V.'}
}
const scan=shallowRef<HTMLCanvasElement|null>(null), exporting=ref(false), progress=ref(''), error=ref('')
const renderHand=computed(()=>({...handwriting.hand,personalForms:store.activeDrawings}))
const selectedText=computed(()=>styleSource.value&&styleSource.value!=='welcome'&&!libraryView.value?doc.text.slice(range.value.start,range.value.end):'')
const pages=computed(()=>typeset(doc,renderHand.value,user.bed))
const sheetDescription=computed(()=>`${doc.format==='notebook'?(notebookSide(doc,pageIndex.value)==='left'?'Левая страница · ':'Правая страница · '):''}${sheetSize.value.w} × ${sheetSize.value.h} мм`)
const pageIndex=computed(()=>Math.min(Math.max(0,current.value),pages.value.count-1))
watch(()=>pages.value.count,n=>{current.value=Math.min(current.value,n-1)})
const canOutput=computed(()=>(!!doc.text.trim() || !!doc.blocks.length) && !pages.value.absent.length && !pages.value.issues.length)
const canSave=computed(()=>canOutput.value&&!exporting.value&&(mode.value!=='scan'||!!scan.value))
const pageDoc=computed(()=>pages.value.paper(pageIndex.value))
const sheetSize=computed(()=>size(pageDoc.value))
const paperProfile=computed(()=>selectedNotebook(doc,user.notebooks))
const paperKinds=[
  {id:'a4',name:'Лист A4',hint:'210 × 297 мм'},
  {id:'a5',name:'Малый лист',hint:'148 × 210 мм'},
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
onMounted(async()=>{
  await store.start()
  if(props.transfer){
    try{
      if(store.saveError)throw Error(store.saveError)
      await store.openDocument({...store.state,handwriting:props.transfer,document:{...blankState().document,title:'',text:'',blocks:[]}})
      user.onboarded=true
      onDocumentCreated()
    }catch{store.saveError='Не удалось создать новую работу. Почерк остался в пробе. Проверьте свободное место.'}
  }
})
let stopImagePaste:(()=>void)|undefined
onMounted(()=>{
  stopImagePaste=listenForImagePaste(document,event=>{
    if(!store.ready||home.value||!editing.value||printLocked.value||libraryView.value||document.querySelector('dialog[open]'))return false
    const target=event.target
    return !(target instanceof Element)||target.id==='phrase'||!target.closest('input,textarea,[contenteditable=true]')
  },file=>{
    tool.value='blocks';toolsExpanded.value=true;pastedImage.value=file
  },message=>{pasteHint.value=message})
})
onBeforeUnmount(()=>stopImagePaste?.())
watch(()=>store.ready,ready=>{
  if(ready&&(saveProblem.value||printCopy.value))home.value=false
})
watch(()=>user.theme,theme=>{
  document.documentElement.dataset.theme=theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='tide'?'#0c1220':'#fafbf9')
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
async function findMissingLetter(){
  const missing=pages.value.firstMissing
  if(!missing||printLocked.value)return
  returnToEditor()
  await nextTick()
  preview.value?.focusWriting()
  preview.value?.setWritingRange(missing.end,missing.start)
  await nextTick()
  document.getElementById('phrase')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function closeGuide() {
  guideOpen.value=false
}
const priorSpeed=shallowRef<{before:Records['handwriting'];after:string}>()
watch(()=>doc.id,()=>{priorSpeed.value=undefined})
watch(()=>priorSpeed.value&&JSON.stringify(handwriting),value=>{
  if(priorSpeed.value&&value!==priorSpeed.value.after)priorSpeed.value=undefined
})
function undoSpeed(){
  if(priorSpeed.value&&!printLocked.value)applyStyle(priorSpeed.value.before)
  priorSpeed.value=undefined
}
function applySpeed(patch:Partial<Records['handwriting']['hand']>){
  if(printLocked.value)return
  const hand={...handwriting.hand,...patch}
  delete hand.review
  const before=snapshot(handwriting)
  applyStyle({...handwriting,hand,savedId:undefined})
  priorSpeed.value={before,after:JSON.stringify(handwriting)}
}
const handMenu=ref<InstanceType<typeof HandDropdown>>()
async function changePrintingHand(){
  bedOpen.value=false
  printCopy.value=undefined
  returnToEditor()
  tool.value='text'
  toolsExpanded.value=true
  await nextTick()
  handMenu.value?.openMenu()
}
function applyStyle(value:Records['handwriting']) {
  if(printLocked.value)return
  store.activateHand(value)
  styleSource.value=null
}
function openLibrary(view:LibraryView) {
  profileOpen.value=false;libraryView.value=view
  if(view!=='hands')void store.syncDocument().catch(()=>{})
}
function returnToEditor() {
  home.value=false;user.onboarded=true
  libraryView.value=null;editing.value=true
}
function chooseHandwriting(target?:SavedHand) {
  if(printLocked.value)return
  editTarget.value=target
  profileOpen.value=false;styleSource.value='editor'
}
async function startMaterial(action:Action){
  closeGuide()
  if(startPage.value)return startPage.value.start(action)
  returnToEditor()
  await nextTick()
  await addMaterial(action)
}
async function openMaterial(action:Action){
  onDocumentOpened()
  await nextTick()
  await addMaterial(action)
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
  error.value='';pasteHint.value=''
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
  if(props.member&&!await refresh())return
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
    progress.value=saved?'Файл передан браузеру для скачивания.':'Сохранение отменено.'
  } catch (e) { progress.value='';error.value=e instanceof Error?e.message:'Экспорт не завершился. Попробуйте сохранить лист отдельно.' }
  finally {exporting.value=false}
}
</script>
<template>
<header class="topbar" :class="{'home-bar':home&&!libraryView}"><div class="top-inner" :inert="homeBusy">
  <a class="brand" href="#" :aria-disabled="!!plotter?.busy||exporting" @click.prevent="showHome" aria-label="Plottery, на главную" title="На главную Студии"><Brand/></a>
  <div class="file-tools"><button class="quiet" :disabled="!store.ready" :aria-current="libraryView==='documents'||libraryView==='prints'?'page':undefined" @click="openLibrary('documents')"><Icon name="page"/>Мои документы</button></div>
  <div class="user-tools">
    <button v-if="member" class="guide-trigger pro-link" :disabled="!!plotter?.busy" :title="member.email+' · аккаунт и готовые страницы'" aria-label="Pro" @click="leaveStudio">Pro</button>
    <button class="guide-trigger" aria-label="Как начать" title="Как начать" @click="guideOpen=true" :disabled="!store.ready||printLocked"><Icon name="help"/><span>Как начать</span></button>
    <button class="icon-button" :aria-label="user.theme==='tide'?'Светлая тема Абрикос':'Тёмная тема Прилив'" :title="user.theme==='tide'?'Включить Абрикос':'Включить Прилив'" @click="user.theme=user.theme==='tide'?'apricot':'tide'"><Icon :name="user.theme==='tide'?'sun':'moon'"/></button>
    <button class="user-button" aria-label="Профиль" @click="profileOpen=true"><Icon name="user"/><span>{{user.name || 'Профиль'}}</span></button>
  </div>
</div></header>
<dialog v-if="member" :ref="guard.dialog" class="image-dialog" aria-label="Доступ Pro" @cancel.prevent>
  <h2>Студия Plottery Pro</h2>
  <p role="alert">{{reason}}</p>
  <p v-if="offline&&sameOwner">Готовые страницы доступны без сети.</p>
  <div class="inline">
    <button class="primary" :disabled="checking" @click="refresh">Проверить доступ</button>
    <button v-if="sameOwner" class="quiet" @click="saveBlob(documentFile(store.state),'plottery.plottery-doc.json')">Скачать исходник</button>
    <a v-if="sameOwner" href="/archive/">Готовые страницы</a>
    <a href="/?account=pro">К аккаунту</a>
  </div>
</dialog>
<StudioUpdate v-if="!member" :blocked="homeBusy||!!homeDraft||exporting||printLocked||bedOpen||!!styleSource"/>
<div v-if="!bedOpen&&!printCopy" class="status-strip">
  <PrintStatus compact @resume="resumePrint">
    <template v-if="editedSincePrint">
      <p>«Вернуться к печати» откроет прежнюю версию. После смены почерка проверьте переносы и начало следующей страницы.</p>
      <button class="quiet" :disabled="!canOutput" @click="continueEdited">Открыть исправленную версию для печати</button>
    </template>
  </PrintStatus>
</div>
<StudioHome v-if="store.ready&&home&&!libraryView" ref="startPage"
  v-model:draft="homeDraft" v-model:plain="homePlain"
  :ready-to-print="canOutput&&!plotter?.busy" @created="onDocumentCreated" @opened="onDocumentOpened"
  @resume="returnToEditor" @choose="openMaterial" @library="openLibrary('documents')"
  @guide="guideOpen=true" @print="returnToEditor();showBed(true)"/>
<main v-else-if="store.ready&&!libraryView" class="studio-work">
  <header class="work-head">
    <div class="work-heading">
      <h1 v-if="editing"><input v-model="doc.title" class="work-title" :readonly="printLocked" aria-label="Название документа" placeholder="Без названия" maxlength="100"></h1>
      <h1 v-else>Экспорт документа</h1>
      <div v-if="editing" class="working-details">
        <button class="paper-shortcut" :disabled="printLocked" aria-label="Выбрать бумагу" @click="openPaper"><Icon name="page"/>{{paperName}} · {{rulings[doc.ruling]}}<span aria-hidden="true">⌄</span></button>
        <PrintEstimate v-if="canOutput" :pages="pages" :index="pageIndex" :doc="doc" :bed="user.bed" :hand="printLocked?undefined:renderHand" @apply="applySpeed"/>
        <button v-if="priorSpeed&&!printLocked" class="link-btn" @click="undoSpeed">Вернуть прежний почерк</button>
      </div>
      <p v-else>{{doc.title || 'Без названия'}}</p>
    </div>
    <div v-if="editing" class="document-actions">
      <button class="quiet" :disabled="printLocked" @click="showExport"><Icon name="download"/>Экспорт</button>
      <PrintAction :index="pageIndex" :count="pages.count" :busy="!!plotter?.busy"
        :disabled="(!plotter?.busy&&!canOutput)" @resume="resumePrint" @choose="printCurrent"/>
    </div>
    <button v-else class="quiet" :disabled="exporting" @click="editing=true"><Icon name="back"/>К редактору</button>
  </header>

  <div v-if="saveProblem" role="alert" :aria-busy="store.documentSaving" class="save-alert">
    <div><strong>{{saveProblem}}</strong><p>Перед закрытием скачайте редактируемую копию документа.</p></div>
    <DocumentFiles backup-only/>
  </div>
  <p v-if="localPrinting?.id===doc.id&&localPrinting" class="meta" role="status">Печатается сохранённая версия страницы {{localPrinting.page}}. Правки не меняют уже отправленные штрихи.</p>
  <div v-if="pages.absent.length||pages.issues.length" class="output-error" role="alert">
    <strong>Печать и экспорт недоступны</strong>
    <p v-if="pages.absent.length">Нет начертаний для {{pages.absent.join(' ')}}. Замените символы или добавьте свои штрихи в настройках почерка.</p>
    <button v-if="pages.firstMissing" class="quiet" :disabled="printLocked" @click="findMissingLetter">Показать в тексте</button>
    <p v-for="issue of pages.issues" :key="issue">{{issue}}</p>
  </div>
  <div class="workspace">
    <section @paste="pasteLecture" id="sheet-view" class="preview" :class="{zoomed}">
      <div v-if="editing&&!printLocked" class="writing-toolbar">
        <div class="alignment-buttons history-buttons" role="group" aria-label="История правок">
          <button :disabled="!canUndo" aria-label="Отменить правку" title="Отменить · Ctrl+Z" aria-keyshortcuts="Control+Z Meta+Z" @mousedown.prevent @click="navigateHistory()"><Icon name="undo"/></button>
          <button :disabled="!canRedo" aria-label="Повторить правку" title="Повторить · Ctrl+Y или Ctrl+Shift+Z" aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" @mousedown.prevent @click="navigateHistory(true)"><Icon name="redo"/></button>
        </div>
        <div class="alignment-buttons" role="group" aria-label="Выравнивание абзаца"><button v-for="a of alignments" :key="a.id" :aria-label="a.name" :title="a.name" :aria-pressed="alignment===a.id" @mousedown.prevent @click="align(a.id)"><svg viewBox="0 0 20 20" aria-hidden="true"><path :d="a.lines"/></svg></button></div>
        <AddMaterial @choose="addMaterial"/>
        <DocumentImport @notes="notes=$event" ref="documents" :work="doc.id" :sources="doc.sources" @insert="insertLecture"/>
        <LectureImport @notes="notes={name:'Текст лекции',text:$event,audio:true}" ref="lectureDialog" @insert="insertLecture"/>
        <button v-if="range.start!==range.end&&doc.text.slice(range.start,range.end).trim()" class="glyph-action transform-action" @mousedown.prevent @click="openTransform"><Icon name="spark"/>Преобразовать</button>
        <button v-if="hasCaret&&caretLetter&&!blockId&&range.end-range.start<=1" class="glyph-action" @mousedown.prevent @click="selectLetter">Начертание «{{caretLetter}}»</button>
        <button v-if="!hasCaret&&doc.text&&!compact" class="glyph-action start-writing" @click="preview?.focusWriting()">Писать на листе</button>
        <span v-if="pasteHint" class="meta" role="status">{{pasteHint}}</span>
      </div>
      <PageNavigation :count="pages.count" :index="pageIndex" :description="sheetDescription" @turn="navigatePage">
        <button class="zoom-control" :aria-pressed="zoomed" @click="toggleZoom">{{zoomed?'Лист целиком':compact?'Увеличить':'По ширине окна'}}</button>
        <a v-if="!editing" class="mobile-jump" href="#export-tools">К экспорту</a>
      </PageNavigation>
      <SheetPreview ref="preview" :pages="pages" :index="pageIndex" :doc="pageDoc" :mode="mode" :theme="user.theme" :read-only="printLocked" :printable="editing&&tool==='paper'?sheetReach:undefined" :artwork="!editing&&exportKind==='sheet'" :travel="travel&&exportKind==='paths'" :selection="tool==='blocks'&&!printLocked?blockId:''" :part="partId" @select="selectBlock" @move="moveNode" @place="placeBlock" @turn="turnPage" @edit="changeText" @activate="startWriting" @range="(start,end,head)=>{range={start,end,head}}" @scan="scan=$event">
        <div v-if="editing&&!printLocked&&!doc.text&&!doc.blocks.length&&tool==='text'&&!hideStart" class="blank-help">
          <button class="dismiss" aria-label="Скрыть подсказку на листе" @click="hideStart=true">×</button>
          <strong>Начните писать на листе</strong>
          <p>Вставьте текст или выберите источник в меню «Добавить».</p>
          <div>
            <button @click="addMaterial('document')"><Icon name="pages"/>Из файла</button>
            <button @click="addMaterial('speech')"><Icon name="mic"/>Из аудио</button>
            <button @click="addMaterial('notes')"><Icon name="spark"/>Конспект</button>
          </div>
        </div>
      </SheetPreview>
      <PageNavigation :count="pages.count" :index="pageIndex" :description="sheetDescription" @turn="navigatePage" v-if="pages.count>1" bottom/>
    </section>
    <aside>
      <section class="panel editor-panel" :class="{collapsed:!toolsVisible}" v-if="editing&&!printLocked" id="editor-tools" aria-label="Инструменты редактора">
        <div class="section-switch editor-tabs" role="group" aria-label="Инструменты"><button v-for="t in tools" :id="t.id+'-tool'" :key="t.id" :aria-pressed="toolsVisible&&tool===t.id" :aria-expanded="compact?toolsVisible&&tool===t.id:undefined" @click="chooseTool(t.id)"><Icon :name="t.icon"/>{{t.name}}</button></div>
        <div v-show="toolsVisible">
        <section v-if="tool==='text'" class="text-settings">
          <div class="hand-controls">
            <HandDropdown ref="handMenu" @apply="applyStyle" @settings="openLibrary('hands')"/>
            <div class="hand-shortcuts">
              <button class="quiet" @click="styleSource='adjust'"><Icon name="tune"/>Настроить</button>
              <button class="quiet" @click="styleSource='photo'"><Icon name="camera"/>По фото</button>
            </div>
          </div>
          <HandwritingSize :doc="doc"/>
          <details class="paragraph-tools">
            <summary>Оформление текста</summary>
            <p class="meta">Выделите слова для подчёркивания или цвета. Без выделения изменится весь абзац.</p>
            <div class="inline">
              <button :aria-pressed="!!paragraphStyle.heading" @mousedown.prevent @click="formatParagraph({heading:!paragraphStyle.heading})">Заголовок</button>
              <button :aria-pressed="inkActive('underline')" @mousedown.prevent @click="markInk('underline')"><u>Подчеркнуть</u></button>
              <button :aria-pressed="inkActive('accent')" @mousedown.prevent @click="markInk('accent')">Цветной акцент</button>
              <button @mousedown.prevent @click="listParagraphs(false)">• Список</button>
              <button @mousedown.prevent @click="listParagraphs(true)">1. Нумерация</button>
            </div>
            <label class="inline">Отступ
              <select :value="paragraphStyle.indent??0" @change="formatParagraph({indent:Number(($event.target as HTMLSelectElement).value)})"><option v-for="n in [0,1,2,3]" :key="n" :value="n">{{n?n*6+' мм':'Нет'}}</option></select>
            </label>
            <p class="meta">Цвет виден на экране и в файле. Плоттер пишет установленной ручкой.</p>
          </details>
          <LetterChoices v-if="selected" :letter="selected" :hand="renderHand" :own="store.drawings[selected]" @choose="pick"/>
        </section>
        <BlockEditor ref="blocksPanel" v-else-if="tool==='blocks'" v-model="doc.blocks" v-model:selection="blockId" v-model:part="partId" :text="doc.text" :pages="pages" :insert-after="insertAfter" :image-paste="pastedImage" @image-received="pastedImage=undefined" @locate="locateBlock"/>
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
        <fieldset v-if="exportKind!=='paths'" class="export-ink">
          <legend>Цвет в файле</legend>
          <div class="ink-bar"><button v-for="(label,key) in inks" :key="key" :data-ink="key" :aria-pressed="doc.ink===key" :disabled="exporting" @click="doc.ink=key"><i></i>{{label}}</button></div>
          <p class="meta">На бумаге цвет зависит от установленной ручки.</p>
        </fieldset>
        <template v-if="exportKind==='scan'">
          <label class="range-label" for="strength">Эффект сканирования <output>{{doc.strength}}%</output></label>
          <input id="strength" v-model.number="doc.strength" type="range" min="0" max="100" step="1">
          <div class="range-ends"><span>Чистый</span><span>Потёртый</span></div>
          <button class="link-btn" @click="doc.scanSeed=randomSeed()">Другой вариант скана</button>
          <label class="check"><input type="checkbox" v-model="doc.scanInk" :disabled="exporting">Переменный нажим текста</label>
          <p class="meta">Эксперимент · Толщина и тон штрихов меняются вдоль строки.</p>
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
      <p v-if="error" class="warning" role="alert">{{error}}</p>
    </aside>
  </div>
</main>
<BedDialog :page-range="pageRange" @handwriting="changePrintingHand" :single-page="singlePage" @history="showPrintHistory" v-if="bedOpen&&store.ready" :doc="doc" :user="user" :pages="pages" :index="pageIndex" :printing="printing" @turn="turnPage" @requested="requestCurrentPrint" @started="rememberPrint()" @rejected="localPrinting=undefined" @close="bedOpen=false"/>
<BedDialog :page-range="pageRange" @handwriting="changePrintingHand" :single-page="singlePage" @history="showPrintHistory" v-if="printCopy&&copyPages" :key="printCopy.document.title" :doc="printCopy.document" :user="printCopy.user" :pages="copyPages" :index="copyPage" printing @turn="copyPage=$event" @requested="(job,speed,right)=>trackPrint(job,speed,printCopy,right)" @started="rememberPrint(printCopy)" @close="printCopy=undefined">
  <template #edited v-if="editedSincePrint">
    <p>В редакторе есть изменения. Проверьте стык страниц после смены почерка.</p>
    <button class="quiet" :disabled="!canOutput" @click="continueEdited">Открыть исправленную версию для печати</button>
    <p class="meta">Для продолжения прежним почерком выберите переход ниже.</p>
  </template>
</BedDialog>
<StudioGuide v-if="guideOpen&&store.ready" v-model:step="guideStep" @choose="startMaterial"
  :ready-to-print="canOutput&&!plotter?.busy" :choosing-handwriting="styleSource==='welcome'" @close="closeGuide" @paper="startWithPaper" @print="closeGuide();returnToEditor();showBed(true)" @handwriting="styleSource='welcome'"/>
<SmartNotes v-if="notes" :origin="notes" :hand="renderHand" :at-caret="hasCaret" :can-print="!plotter?.busy" :save="saveNotes" @close="notes=undefined" @audio="notes=undefined;lectureDialog?.open('','speech')"/>
<TransformSelection v-if="fragment" :source="fragment.source" :hand="renderHand" @apply="applyTransform" @close="fragment=undefined"/>
<StylePicker v-if="styleSource" :adding="styleSource==='add'" :editing="styleSource==='editor'" :target="styleSource==='editor'?editTarget:undefined"
  :start="styleSource==='photo'||styleSource==='adjust'?styleSource:undefined" :doc="doc" :bed="user.bed" :selection="selectedText" :page-count="pages.count" :welcome="styleSource==='welcome'" @apply="applyStyle" @close="styleSource=null"/>
<StudioLibrary v-if="libraryView" :initial="libraryView" :from-home="home" :read-only="printLocked" @close="home?libraryView=null:returnToEditor()" @opened="openLibraryCopy" @created="onDocumentCreated" @handwriting="returnToEditor();styleSource='add'" @edit="chooseHandwriting"/>
<ProfilePanel v-if="profileOpen&&store.ready" @close="profileOpen=false" @tour="profileOpen=false;guideOpen=!printLocked" @handwriting="openLibrary('hands')" @documents="openLibrary('documents')"/>
</template>

<style scoped>
:global(html:not([data-theme=tide]) .topbar.home-bar){background:var(--bg);color:#17223c;--text:#17223c;--surface:#fff;--line:#d9dfeb;--muted:#52607a;--accent:#214fc8;--start:#275aed;--end:#6e8bfa}
.topbar.home-bar{border-bottom-color:transparent}
.home-bar .top-inner{min-height:68px}
@media(prefers-reduced-motion:no-preference){
  .studio-work{animation:enter-work .25s ease-out}
  @keyframes enter-work{from{opacity:0}}
}
.pro-link{background:var(--tint);color:var(--accent);border:1px solid var(--line);border-radius:8px;min-height:32px;padding:5px 12px}
.hand-controls{min-width:0}
.hand-shortcuts{display:flex;gap:7px;margin-top:10px}
.hand-shortcuts button{flex:1;font-size:.84rem;white-space:nowrap;padding:8px 5px;color:var(--accent)}
.hand-shortcuts .icon{width:16px;height:16px}
.export-ink{margin:16px 0 20px}
.export-ink p{margin-top:9px}
.paragraph-tools{font-size:.92rem}
@media(max-width:600px){.pro-link{padding:3px;min-width:30px}}
.blank-help{position:absolute;top:21%;left:50%;transform:translateX(-50%);width:min(92%,420px);padding:20px 14px;text-align:center;color:#243759;border:1px solid #dde5f2;background:#f8faffed;border-radius:14px;line-height:1.4}
.blank-help .dismiss{position:absolute;right:3px;top:3px;color:#536584;width:26px;height:26px;background:transparent}
.blank-help strong{font-size:clamp(.86rem,2vw,1rem)}
.blank-help p{font-size:.84rem;color:#526584;margin:6px auto 12px;max-width:275px}
.blank-help div{display:flex;justify-content:center;gap:5px;flex-wrap:wrap}
.blank-help div button{display:inline-flex;align-items:center;gap:5px;color:#214fc8;background:white;border:1px solid #d3def5;padding:7px;border-radius:8px;font-size:.79rem;font-weight:600}
.blank-help div button:hover{background:#e9efff}
.blank-help .icon{width:16px;height:16px;color:inherit}
@media(max-width:600px){.blank-help{padding:22px 6px 12px}.blank-help .icon{display:none}.blank-help div button{padding:6px 4px;font-size:.76rem}}
</style>
