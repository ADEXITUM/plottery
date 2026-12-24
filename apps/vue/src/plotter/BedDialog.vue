<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,shallowRef,watch,watchEffect} from 'vue'
import type {ClampEdge,GridDirection,LetterDocument,PaperMargins,PointMm,Records} from '../data/model'
import type {DocumentPages} from '../rendering/document-layout'
import {asBlob,rowY,size,rulingStep} from '../rendering/pages'
import {basename,saveBlob} from '../rendering/exports'
import {paperMargins} from '../rendering/margins'
import {bed,contactPosition,stand,defaultBed,centered,clampStrip,contains,fitMargins,freeArea,inkBounds,onBed,placementProblem,printableArea,observeDirection,trialPoints,firstLineOnRuler,marginsAtRulerPoint,sheetTransform,fromCarriageCorner,notebookStart,notebookMargins,notebookPlacement,rulerOffset,type Rect} from './bed'
import {cornerSvg,setPlotterInk} from './bed-export'
import {canPrintSpread} from './spread'
import {sheetJob} from './sheet-job'
import {archiveRequest} from './print-archive'
import RulerCalibration from './RulerCalibration.vue'
import {isA4BodyPlacement,notebookRedLineX,paperTopReach,topReach,upperRightPark,upperRightStop} from './bed'
import {placeSpread} from './notebook-layout'
import {notebookRedField,notebookSide,pageGrid,printOffset,redMargin,selectedNotebook,setTextMargins} from '../data/notebook-paper'
import {useLocalOption} from '../data/local-option'
import PrintAlignment from '../editor/PrintAlignment.vue'
import FirstNotebookPage from '../editor/FirstNotebookPage.vue'
import PlotterControls from './PlotterControls.vue'
import {printSteps,usePrintSteps,type TableTab} from './print-steps'
import PrintStatus from './PrintStatus.vue'
import {plotter,jobDigest,dismissedPlotterRun} from './controller'
import PlacementGuide from './PlacementGuide.vue'

import type {PrintRange} from './print-session'
const props=defineProps<{doc:LetterDocument;user:Records['user'];pages:DocumentPages;index:number;printing?:boolean;singlePage?:boolean;pageRange?:PrintRange}>()
const emit=defineEmits<{close:[];handwriting:[];history:[];turn:[index:number];started:[];rejected:[];requested:[job:string,speed:'standard'|'fast',right?:string]}>()
const modal=ref<HTMLDialogElement>(),heading=ref<HTMLHeadingElement>(),backToPrint=ref<HTMLButtonElement>(),ink=ref<SVGGElement>(),bounds=shallowRef<Rect>()
const tab=ref<TableTab>(props.printing?'manual':'sheet')
const guideOpen=ref(false)
const advanced=useLocalOption('plottery.advanced')
watch(advanced,enabled=>{
  if(!enabled&&(tab.value==='trial'||tab.value==='ruler'))tab.value='sheet'
})
const showSheet=computed(()=>tab.value==='sheet'||(tab.value==='manual'&&!calibratingPen.value))
const profile=computed(()=>props.user.bed??defaultBed),free=computed(()=>freeArea(profile.value)),strip=computed(()=>clampStrip(profile.value))
const firstIndex=computed(()=>(props.pageRange?.first??1)-1)
const lastPage=computed(()=>Math.min(props.pageRange?.last??props.pages.count,props.pages.count))
const choices=computed(()=>Array.from({length:lastPage.value-firstIndex.value},(_,i)=>firstIndex.value+i+1))
function selectPage(index:number){
  if(index>=firstIndex.value&&index<lastPage.value)emit('turn',index)
}
const pageDoc=computed(()=>props.pages.paper(props.index))
const redField=computed(()=>notebookRedField(pageDoc.value))
const paperProfile=computed(()=>selectedNotebook(props.doc,props.user.notebooks))
const sheet=computed(()=>size(pageDoc.value)),placement=computed(()=>pageDoc.value.bedPlacement??centered(sheet.value))
const margins=computed(()=>paperMargins(pageDoc.value,sheet.value.w,sheet.value.h))
const localStart=computed(()=>({x:margins.value.left,y:rowY(0,pageDoc.value)}))
const start=computed(()=>{
  const page=pageDoc.value
  const delta=page.format==='notebook'?printOffset(page,page.firstPageSide??'left'):{x:0,y:0}
  return firstLineOnRuler(sheet.value,placement.value,{x:localStart.value.x+delta.x,y:localStart.value.y+delta.y})
})
const enteringStart=computed(()=>placement.value.anchor==='firstLine')
const reading=computed(()=>enteringStart.value?start.value:placement.value)
const placementError=ref(''),placementNotice=ref('')
const offset=computed(()=>rulerOffset(profile.value))
const cornerStart=computed(()=>offset.value&&fromCarriageCorner(start.value,offset.value))
const paperRect=computed(()=>onBed({x:0,y:0,...sheet.value},sheet.value,placement.value))
const inkTop=computed(()=>paperTopReach(pageDoc.value.format))
const writingArea=computed(()=>freeArea(profile.value,inkTop.value))
const pageReach=computed(()=>printableArea(sheet.value,placement.value,profile.value,inkTop.value))
const contactOpen=ref(false)
const contactTarget=computed(()=>contactPosition(sheet.value,placement.value,profile.value,inkTop.value))
const contactProbe=computed(()=>{
  const target=contactTarget.value
  if(!target)return
  const {x,y,w,h}=paperRect.value,{edge,depth}=profile.value
  return JSON.stringify({face:contactFace.value,center:[target.x,target.y],paper:[[x,y],[x+w,y+h]],clip:{edge,depth},inkTop:inkTop.value})
})
const paperShade=computed(()=>{
  const {w,h}=sheet.value,reach=pageReach.value
  const outside='M0 0H'+w+'V'+h+'H0Z'
  return outside+(reach.w&&reach.h?'M'+reach.x+' '+reach.y+'h'+reach.w+'v'+reach.h+'h'+(-reach.w)+'Z':'')
})
const gridRect={x:0,y:0,...bed}
const pageSide=computed(()=>props.doc.format==='notebook'?notebookSide(props.doc,props.index):undefined)
const pageHeading=computed(()=>pageSide.value==='right'?'Правая страница':pageSide.value==='left'?'Левая страница':'Лист на столе')
const printWizard=computed(()=>!!props.printing)
const calibratingPen=computed(()=>printWizard.value&&tab.value==='manual'&&!!plotter.value?.bound&&
  !plotter.value.liftReady&&(!selectedPrintStep.value||selectedPrintStep.value==='device'))
const secondSheet=computed<Rect|undefined>(()=>{
  if(!pageSide.value)return
  const active=paperRect.value,spread=pageDoc.value.spread
  if(props.doc.notebookLayout==='upright')
    return {...active,x:active.x+(pageSide.value==='left'?active.w:-active.w)}
  if(!spread||placement.value.turn!=='left'||!placement.value.rotated)return
  const above=spread.side==='lower'
  const height=spread.widths?.[above?'upper':'lower']??active.h
  return {...active,y:above?active.y-height:active.y+active.h,h:height}
})
const otherPage=computed(()=>printWizard.value&&tab.value==='manual'?secondSheet.value:undefined)
const otherRedLine=computed(()=>{
  const page=otherPage.value
  if(!page)return
  const side=pageSide.value==='left'?'right':'left',margin=redMargin(pageDoc.value,side)
  if(margin<=0)return
  if(props.doc.notebookLayout==='upright'){
    if(margin>=page.w)return
    const x=page.x+(side==='left'?margin:page.w-margin)
    return {x1:x,x2:x,y1:page.y,y2:page.y+page.h}
  }
  if(margin>=page.h)return
  const y=page.y+(side==='right'?margin:page.h-margin)
  return {x1:page.x,x2:page.x+page.w,y1:y,y2:y}
})
const otherGrid=computed(()=>{
  const rect=otherPage.value
  if(!rect)return
  const other=props.pages.paper(props.index+1),grid=pageGrid(other)
  if(!grid)return
  const p={...placement.value,x:rect.x,y:rect.y}
  const origin=firstLineOnRuler(size(other),p,{x:grid.left,y:grid.top})
  return {...origin,w:p.rotated?grid.height:grid.width,h:p.rotated?grid.width:grid.height}
})
const ruling=computed(()=>pageGrid(pageDoc.value))
const turnedSpread=computed(()=>!!pageDoc.value.spread&&placement.value.rotated&&placement.value.turn==='left')
const placementHeading=computed(()=>turnedSpread.value?'Поверните тетрадь верхом влево':props.doc.format==='notebook'?'Уложите тетрадь':'Положите лист на стол')
const placementSteps=computed(()=>{
  if(props.doc.notebookLayout==='upright')
    return ['Положите '+(pageSide.value==='left'?'левую':'правую')+' страницу на сетку.','Под вторую половину поставьте опору вровень со столом.']
  const spread=pageDoc.value.spread
  if(turnedSpread.value&&spread){
    if(spread.alignToBody)return ['Нижний срез положите вдоль правой линии сетки.','Наружный край левой страницы подведите к нижнему краю корпуса.']
    return ['Совместите первую полную линию с X'+spread.firstRuleX+' мм.','Совместите сгиб с Y'+spread.foldY+' мм.']
  }
  if(props.doc.format==='a4'&&props.doc.orientation==='portrait'){
    const p=placement.value
    if(isA4BodyPlacement(p))return ['Подведите лист до упора в нижний край корпуса.','Совместите левый край листа с левой линией сетки.']
    if(!p.rotated&&p.x===0&&p.y===0)return ['Совместите верхний левый угол листа с углом сетки.']
  }
  return ['Совместите края бумаги с контуром на схеме.']
})
const placementKey=computed(()=>JSON.stringify([props.index,placement.value,paperRect.value,pageDoc.value.spread,
  props.doc.notebookLayout,profile.value.edge,profile.value.depth]))
const sameJob=ref(false)
const {deviceReady,paperReady,printHeld,holdPrint,confirmPaper,nextPrintPage,selectedPrintStep,printStep,selectPrintStep}=
  usePrintSteps(tab,()=>props.index,selectPage,placementKey,sameJob)
const hasOffset=computed(()=>{
  if(!pageSide.value)return false
  const {x,y}=printOffset(props.doc,pageSide.value)
  return x!==0||y!==0
})
const unreachableOuter=computed(()=>{
  if(!pageDoc.value.spread)return 0
  const {x,w}=pageReach.value
  return pageSide.value==='right'?sheet.value.w-x-w:x
})
const unreachableWriting=computed(()=>{
  const field=redField.value
  if(!field||field.width<=0)return
  const beyond=unreachableOuter.value-field.width
  if(beyond<=.05||!ruling.value||props.doc.ruling!=='grid')return
  return mm(beyond)+' мм за красной линией, около '+mm(beyond/ruling.value.width)+' кл.'
})
const contactFace=computed(()=>props.doc.notebookLayout==='upright'
  ? (pageSide.value==='right'?'upright-right':'upright-left')
  : placement.value.rotated&&placement.value.turn==='left'?pageDoc.value.spread?.side:undefined)
const editingFirst=ref(false)
const plotterBusy=computed(()=>!!plotter.value?.busy)
const settingReference=computed(()=>props.printing&&tab.value==='manual'&&!!plotter.value?.port&&!plotter.value.bound)
const byStop=ref(false)
const stopGuide=computed(()=>!!plotter.value?.candidate||byStop.value)
const penPosition=computed(()=>plotter.value?.bound?{x:plotter.value.x,y:plotter.value.y}:stopGuide.value?upperRightStop:upperRightPark)
const atParking=computed(()=>plotter.value?.bound&&!plotterBusy.value&&penPosition.value.x===upperRightPark.x&&penPosition.value.y===upperRightPark.y)
const penNote=computed(()=>!plotter.value?.bound?(stopGuide.value?'Правый верхний упор':'Метка старта и возврата'):
  plotterBusy.value?'Ручка в движении':atParking.value?'На метке возврата':'Положение ручки по расчёту контроллера')
const deviceSetup=computed(()=>props.printing&&tab.value==='manual'&&printStep.value==='device'&&!advanced.value)
const guidePen=computed(()=>settingReference.value&&!plotterBusy.value)
const fieldInset=1.5
const redLineX=computed(()=>{
  const side=notebookSide(props.doc,props.index),outer=redMargin(pageDoc.value,side)
  return paperRect.value.x+(side==='left'?outer:sheet.value.w-outer)
})
function setRedLine(e:Event) {
  const left=paperRect.value.x,right=left+sheet.value.w
  const x=number(e,redLineX.value,left,right)
  props.doc.redMarginMm=notebookSide(props.doc,props.index)==='left'?x-left:right-x
}
const problem=computed(()=>placementProblem(bounds.value,sheet.value,placement.value,profile.value,pageDoc.value))
const sheetReady=computed(()=>!problem.value&&!props.pages.issues.length&&!props.pages.absent.length)
const canExport=computed(()=>!!offset.value&&sheetReady.value)
const fitted=computed(()=>fitMargins(sheet.value,placement.value,writingArea.value,margins.value))
const canFit=computed(()=>fitted.value&&Object.entries(fitted.value).some(([k,v])=>
  (!pageGrid(pageDoc.value)||k==='left'||k==='right')&&v!==margins.value[k as keyof PaperMargins]))
const transform=computed(()=>sheetTransform(sheet.value,placement.value))
const viewBox=computed(()=>{
  const r=showSheet.value?paperRect.value:gridRect,pad=8
  const other=otherPage.value
  const home=tab.value==='ruler'&&offset.value?{x:-offset.value.x,y:-offset.value.y}:{x:0,y:0}
  const x=Math.min(0,r.x,home.x,other?.x??0)-pad
  const y=Math.min(showSheet.value?upperRightStop.y-34:0,r.y,home.y,other?.y??0)-pad
  return [x,y,Math.max(showSheet.value?upperRightStop.x+2:bed.w,r.x+r.w,home.x,other?other.x+other.w:0)+pad-x,
    Math.max(bed.h,r.y+r.h,home.y,other?other.y+other.h:0)+pad-y].join(' ')
})
function setOffset(value?:PointMm) {props.user.bed={...profile.value,rulerOffset:value??null}}
function placeNotebook() {
  const bedProfile={...profile.value}
  const custom=props.doc.format==='notebook'
  const first=custom?notebookSide(props.doc,0):'right'
  const outer=custom?redMargin(pageDoc.value,notebookSide(props.doc,props.index)):undefined
  const doc={...props.doc,format:'notebook' as const}
  if(!custom) {
    doc.orientation='portrait'
    doc.notebookSize={w:148,h:208.5}
    doc.ruling='grid'
  }
  const saved=custom?doc.margins:undefined
  const fields={...margins.value,right:saved?.right??Math.max(0,notebookPlacement.x+size(doc).w-notebookRedLineX+fieldInset),bottom:saved?.bottom??5}
  const gridTop=pageGrid(doc)?.top??0
  const m=notebookMargins(size(doc),bedProfile,fields,rulingStep(doc),gridTop)
  if(!m) {placementError.value='В этой укладке мало места для строки. Проверьте размеры листа и зажим.';return}
  props.user.bed=bedProfile
  Object.assign(props.doc,{format:doc.format,orientation:doc.orientation,notebookSize:doc.notebookSize,ruling:doc.ruling})
  const squared=doc.ruling==='grid'||doc.ruling==='dots'
  props.doc.bedPlacement={...notebookPlacement,y:(squared?30:0)-gridTop}
  props.doc.firstPageSide=first
  props.doc.redMarginMm=outer
  delete props.doc.spread
  props.doc.margins=m
  placementError.value=''
}
type Spread=NonNullable<LetterDocument['spread']>
function placeSide(side:Spread['side'],changes:Partial<Spread>={}) {
  placementNotice.value=''
  const next={...pageDoc.value}
  if(!placeSpread(next,profile.value,side,changes)) {placementError.value='С этими замерами страница не помещается в доступной зоне.';return}
  const first=(side==='lower')===(props.index%2===0)?'left':'right'
  Object.assign(props.doc,{format:next.format,orientation:next.orientation,ruling:next.ruling,spread:next.spread,bedPlacement:next.bedPlacement,
    notebookSize:next.notebookSize,margins:next.margins,firstPageSide:first})
  placementError.value=''
}
function saveSpreadPlacement() {
  const saved=paperProfile.value,spread=props.doc.spread
  if(!saved||!spread)return
  const {side,foldY,firstRuleX,alignToBody,outerMargin,widths,outerMargins}=spread
  saved.paper.spread={side,outerMargin,widths,outerMargins,...saved.paper.spread,foldY,firstRuleX,alignToBody}
  placementNotice.value='Укладка сохранена в «'+saved.name+'».'
}
function measureSide(key:'foldY'|'firstRuleX'|'outerMargin',e:Event,min:number,max:number) {
  const s=pageDoc.value.spread
  if(s) placeSide(s.side,{[key]:number(e,s[key],min,max)})
}
const spreadRedY=computed(()=>{
  const s=pageDoc.value.spread
  return s?s.foldY+(s.side==='upper'?-1:1)*(sheet.value.w-s.outerMargin):0
})
function setSpreadRed(e:Event) {
  const s=pageDoc.value.spread
  if(!s)return
  const sign=s.side==='upper'?-1:1
  const ends=[40,500].map(w=>s.foldY+sign*(w-s.outerMargin))
  const y=number(e,spreadRedY.value,Math.min(...ends),Math.max(...ends))
  const width=sign*(y-s.foldY)+s.outerMargin
  placeSide(s.side,{widths:{...s.widths,[s.side]:width}})
}
function setRightBlindWidth(e:Event) {
  const s=pageDoc.value.spread
  if(s?.side!=='upper')return
  const input=e.target as HTMLInputElement,width=input.valueAsNumber
  if(input.validity.valid&&Number.isFinite(width)) {
    const foldY=free.value.y-width+sheet.value.w-s.outerMargin
    placeSide('upper',{foldY})
  }
  input.value=String(mm(Math.max(0,unreachableOuter.value-s.outerMargin)))
}
function changeAnchor(e:Event) {
  const anchor=(e.target as HTMLSelectElement).value==='firstLine'?'firstLine':undefined
  props.doc.bedPlacement={...placement.value,anchor}
  placementError.value=''
}
function useNotebookMark() {
  const p={x:0,y:0,rotated:false,anchor:'firstLine'} as const
  const m=marginsAtRulerPoint(sheet.value,p,notebookStart,margins.value)
  if(!m) {placementError.value='С выбранными полями отметка не оставляет места для письма.';return}
  props.doc.bedPlacement=p;props.doc.margins=m;delete props.doc.spread;placementError.value='';tab.value='sheet'
}
async function exportPlaced() {
  if(!canExport.value||!offset.value) return
  const svg=cornerSvg(props.pages,props.index,sheet.value,placement.value,profile.value)
  try {await saveBlob(asBlob(svg),basename(props.doc)+'-стол-'+String(props.index+1).padStart(3,'0')+'.svg')}
  catch(e){jobNotice.value=String(e)}
}
const jobNotice=ref('')
function pageJob(host:SVGGElement,index:number,rect:Rect,face:typeof contactFace.value,top:number,single=false){
  if(index<firstIndex.value||index>=lastPage.value)throw Error('Страница вне выбранного диапазона. Выберите диапазон заново.')
  return {...sheetJob(host,profile.value,rect,face,upperRightPark,top),
    page:{number:index+1,total:props.pages.count,end:props.pageRange?lastPage.value:undefined,single:single||undefined,side:face?undefined:pageSide.value}}
}
function currentJob(single=false) {
  if(!ink.value||!sheetReady.value)throw Error(problem.value||'Проверьте размещение листа.')
  return pageJob(ink.value,props.index,paperRect.value,contactFace.value,inkTop.value,single)
}
// The preview cross and the USB request share the exact transformed stroke list.
const dialogReady=ref(false),preparedJob=shallowRef<ReturnType<typeof currentJob>>(),jobError=ref('')
watchEffect(()=>{
  preparedJob.value=undefined;jobError.value=''
  if(!dialogReady.value||!props.printing||tab.value!=='manual'||!ink.value||!bounds.value||!sheetReady.value)return
  try{preparedJob.value=currentJob(props.singlePage)}catch(e){jobError.value=e instanceof Error?e.message:String(e)}
},{flush:'post'})
watch([preparedJob,()=>plotter.value?.jobDigest,plotterBusy],async([job,expected,busy],_,onCleanup)=>{
  sameJob.value=false
  let current=true
  onCleanup(()=>{current=false})
  if(!job||!expected||busy)return
  if(plotter.value?.phase==='print'&&dismissedPlotterRun.value===plotter.value.run)return
  try{
    const digest=await jobDigest(JSON.stringify(job))
    if(current)sameJob.value=digest===expected
  }catch{ /* The next start check reports invalid geometry. */ }
},{immediate:true,flush:'post'})
// Measure the second page in the same SVG coordinate system only for an eligible pair.
const rightJob=computed(()=>{
  const index=props.index+1,svg=ink.value?.ownerSVGElement
  if(!svg||!preparedJob.value||!canPrintSpread(contactFace.value,index,lastPage.value,props.singlePage))return
  const page=props.pages.paper(index),dimensions=size(page),at=page.bedPlacement
  if(page.spread?.side!=='upper'||!at?.rotated||at.turn!=='left')return
  const host=document.createElementNS('http://www.w3.org/2000/svg','g')
  host.setAttribute('visibility','hidden')
  host.setAttribute('transform',sheetTransform(dimensions,at))
  svg.append(host)
  try{
    setPlotterInk(host,props.pages,index)
    const error=placementProblem(inkBounds(host),dimensions,at,profile.value,page)
    if(error)return {error}
    const rect=onBed({x:0,y:0,...dimensions},dimensions,at)
    const job=pageJob(host,index,rect,'upper',paperTopReach(page.format))
    return {strokes:job.strokes,raw:JSON.stringify(job)}
  }catch(e){return {error:e instanceof Error?e.message:String(e)}}
  finally{host.remove()}
})
watch(()=>plotter.value?.page,n=>{
  const state=plotter.value
  if(n&&state?.spread?.leftParked&&state.spread.leftPage===props.index+1&&n===props.index+2){
    selectedPrintStep.value='print'
    emit('turn',n-1)
  }
})
const showPaperTop=computed(()=>printWizard.value&&tab.value==='manual'&&printStep.value==='paper')
const marker=computed(()=>{
  if(settingReference.value||calibratingPen.value)return
  if(!props.printing||tab.value!=='manual')return start.value
  const first=preparedJob.value?.strokes[0]?.[0]
  return first?{x:first[0],y:first[1]}:undefined
})
function archivePage(job:string,speed:'standard'|'fast',right?:string){
  return archiveRequest(job,speed,props.doc.title,right)
}
function printRequest() {
  if(!preparedJob.value)throw Error(jobError.value||'Нет штрихов для печати.')
  return JSON.stringify(preparedJob.value)
}
async function downloadJob() {
  if(!ink.value||!sheetReady.value) return
  try {
    const job=currentJob()
    if(!await saveBlob(new Blob([JSON.stringify(job)],{type:'application/json'}),basename(props.doc)+'-'+(props.index+1)+'.plottery.json'))return
    jobNotice.value='Задание сохранено. Страница '+(props.index+1)+' из '+props.pages.count+', штрихов '+job.strokes.length+'.'
  } catch(e) { jobNotice.value=e instanceof Error?e.message:'Не удалось сохранить задание.' }
}
function setEdge(e:Event) {
  const edge=(e.target as HTMLSelectElement).value as ClampEdge
  props.user.bed={...profile.value,edge,depth:edge==='none'?0:profile.value.depth||23,clampConfigured:true}
}
function number(e:Event,previous:number,min:number,max:number) {
  const el=e.target as HTMLInputElement
  const v=Number.isFinite(el.valueAsNumber)?Math.min(max,Math.max(min,Math.round(el.valueAsNumber*10)/10)):previous
  el.value=String(v);return v
}
function setDepth(e:Event) {props.user.bed={...profile.value,depth:number(e,profile.value.depth,1,100),clampConfigured:true}}
function move(k:'x'|'y',e:Event) {
  const v=number(e,reading.value[k],-300,300)
  placementError.value=''
  if(enteringStart.value&&pageGrid(pageDoc.value)) {
    const delta=v-start.value[k],s=pageDoc.value.spread
    if(s) placeSide(s.side,k==='x'?{firstRuleX:s.firstRuleX+delta}:{foldY:s.foldY+delta})
    else props.doc.bedPlacement={...placement.value,[k]:placement.value[k]+delta}
    return
  }
  if(!enteringStart.value) {
    const s=pageDoc.value.spread
    if(s&&placement.value.rotated&&placement.value.turn==='left') placeSide(s.side,k==='x'?{firstRuleX:s.firstRuleX+v-placement.value.x}:{foldY:s.foldY+v-placement.value.y})
    else props.doc.bedPlacement={...placement.value,[k]:v}
    return
  }
  const target=firstLineOnRuler(sheet.value,placement.value,localStart.value)
  target[k]+=v-start.value[k]
  const m=marginsAtRulerPoint(sheet.value,placement.value,target,margins.value)
  if(m) setTextMargins(props.doc,m)
  else {
    const input=e.target as HTMLInputElement
    placementError.value='Точка вне области письма. Проверьте положение листа и поля.'
    input.value=String(mm(start.value[k]))
  }
}
function rotate(e:Event) {
  const turn=(e.target as HTMLSelectElement).value
  props.doc.bedPlacement={...centered(sheet.value,turn!=='0'),turn:turn==='left'?'left':undefined,anchor:placement.value.anchor}
  delete props.doc.spread
  placementError.value=''
}
const mm=(n:number)=>Number(n.toFixed(2))
function fit() {
  if(!fitted.value)return
  const m=pageGrid(pageDoc.value)?{...margins.value,left:fitted.value.left,right:fitted.value.right}:fitted.value
  const s=pageDoc.value.spread
  if(s) placeSide(s.side,{sideMargins:{...s.sideMargins,[s.side]:m}})
  else setTextMargins(props.doc,m)
}
watchEffect(()=>{
  if(!ink.value) return
  setPlotterInk(ink.value,props.pages,props.index)
  bounds.value=inkBounds(ink.value)
},{flush:'post'})

// A visual rehearsal in bed coordinates, independent of the serial agent.
const trial=ref<'square'|'x'|'y'>('square'),progress=ref(0),playing=ref(false)
const directions:Record<GridDirection,string>={right:'Вправо',left:'Влево',up:'Вверх',down:'Вниз'}
const axes=['x','y'] as const
const points=computed(()=>trialPoints(trial.value,profile.value.axes))
function recordDirection(axis:'x'|'y',event:Event) {
  const direction=(event.target as HTMLSelectElement).value as GridDirection|''
  props.user.bed=observeDirection(profile.value,axis,direction)
  stop()
}
const path=computed(()=>points.value.map(p=>p.join(',')).join(' '))
const cursor=computed(()=>{
  const ps=points.value,t=progress.value*(ps.length-1),i=Math.min(ps.length-2,Math.floor(t)),f=t-i
  return {x:ps[i][0]+(ps[i+1][0]-ps[i][0])*f,y:ps[i][1]+(ps[i+1][1]-ps[i][1])*f}
})
let frame=0
function stop(){cancelAnimationFrame(frame);playing.value=false;progress.value=0}
function play(){
  stop();playing.value=true
  const began=performance.now(),duration=trial.value==='square'?4800:1600
  function tick(now:number) {
    progress.value=Math.min(1,(now-began)/duration)
    if(progress.value<1) frame=requestAnimationFrame(tick)
    else playing.value=false
  }
  frame=requestAnimationFrame(tick)
}
watch([trial,tab],stop)
watch(tab,async()=>{
  await nextTick()
  if(!props.printing||!modal.value)return
  modal.value.scrollTop=0
  const target=backToPrint.value??heading.value
  target?.focus({preventScroll:true})
})
onMounted(async()=>{modal.value!.showModal();dialogReady.value=true;await nextTick();if(ink.value) bounds.value=inkBounds(ink.value)})
onBeforeUnmount(stop)
const edges={left:'Слева',right:'Справа',top:'Сверху',bottom:'Снизу',none:'Зажим снят'}
</script>
<template><dialog ref="modal" class="bed-dialog" :class="{'print-wizard':printWizard}" aria-labelledby="bed-title" @cancel.prevent="emit('close')">
  <header class="welcome-head"><div><h2 ref="heading" id="bed-title" tabindex="-1">{{printing?'Печать на плоттере':'Стол плоттера'}}</h2>
    <p v-if="printing" class="print-document">{{doc.title||'Без названия'}}<template v-if="pageRange"> · Диапазон {{pageRange.first}}–{{lastPage}}</template><template v-if="tab!=='manual'||pages.count===1"> · Страница {{index+1}} из {{pages.count}}<template v-if="printWizard&&pageSide"> · {{pageHeading.toLowerCase()}}</template></template></p>
  </div>
  <button v-if="printing&&plotterBusy" class="quiet" @click="emit('close')">Свернуть мастер</button>
  <div v-else class="mode-switch" role="group" aria-label="Режим настроек">
    <button :aria-pressed="!advanced" @click="advanced=false">Обычный</button>
    <button :aria-pressed="advanced" @click="advanced=true">Расширенный</button>
  </div>
  <button class="dismiss" :aria-label="printing?'Вернуться в редактор':'Закрыть схему стола'" @click="emit('close')">×</button></header>
  <div v-if="printing&&tab==='manual'&&pages.count>1" class="print-page">
    <label class="page-picker">{{singlePage?'Только одна страница':'Печатать со страницы'}}
      <select :value="index" :disabled="plotterBusy" @change="selectPage(Number(($event.target as HTMLSelectElement).value))">
        <option v-for="n in choices" :key="n" :value="n-1">{{n}} из {{pages.count}}{{pageSide?(notebookSide(doc,n-1)==='left'?' · левая':' · правая'):''}}</option>
      </select>
    </label>
    <button v-if="index>firstIndex&&!plotterBusy" class="quiet" @click="selectPage(firstIndex)">{{pageRange?'К началу диапазона':'К первой странице'}}</button>
  </div>
  <ol v-if="printWizard&&tab==='manual'" class="print-steps" aria-label="Этапы печати">
    <li v-for="step in printSteps" :key="step.id">
      <button type="button" :aria-current="step.id===printStep?'step':undefined"
        :class="{past:step.id!==printStep&&(step.id==='device'?deviceReady:step.id==='paper'&&paperReady)}"
        :disabled="plotterBusy||step.id!==printStep&&(step.id==='paper'&&!deviceReady||step.id==='print'&&(!deviceReady||!paperReady))"
        @click="selectPrintStep(step.id)">{{step.label}}</button>
    </li>
  </ol>
  <PrintStatus v-if="tab!=='manual'&&(plotterBusy||plotter?.turnPage)" compact @resume="tab='manual'"/>
  <div v-if="tab!=='manual'&&printing" class="back-row print-back"><button ref="backToPrint" class="link-btn" @click="tab='manual'">← К печати</button></div>
  <div v-if="advanced&&(!printing||tab!=='manual')" class="tool-picker"><label class="field">Настройки стола
    <select v-model="tab"><option value="sheet">Размещение листа</option><option value="ruler">Замеры линейки</option><option value="trial">Проверка осей на экране</option></select></label>
  </div>
  <PlacementGuide v-if="guideOpen" :page="pageDoc" :active="paperRect" :other="secondSheet" :side="pageSide"
    :heading="placementHeading" :steps="placementSteps" :placement="placement" @close="guideOpen=false"/>
  <div class="bed-content" :class="{'print-layout':printing&&tab==='manual'}">
    <div class="bed-preview"><figure><svg class="bed-map" :viewBox="viewBox" role="img" :aria-label="calibratingPen?'Перо у стола для пробы подъёма':showSheet?'Размещение листа и штрихов на сетке':tab==='trial'?'План сухого прогона на сетке':'Ориентир кончика и ноль линейки'">
      <defs>
        <g id="bed-pen-shape" transform="rotate(-29)" stroke-linejoin="round" stroke-linecap="round">
          <path d="M0 0l-4-8v-18q0-3 3-3h2q3 0 3 3v18Z" fill="#178c83" stroke="#effcf9" stroke-width="2.4"/>
          <path d="M0 0l-4-8v-18q0-3 3-3h2q3 0 3 3v18Z" fill="#178c83" stroke="#163d42" stroke-width="1.2"/>
          <path d="M-4-8h8L0 0Z" fill="#dbeae8" stroke="#163d42" stroke-width="1.2"/>
          <path d="M-2-24v12" stroke="#9fe2d8" stroke-width="1.1"/>
          <path d="M1-25h4v8" fill="none" stroke="#163d42" stroke-width="1.6"/>
        </g>
        <pattern id="bed-grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" stroke="#89a2a2" fill="none" stroke-width=".35"/></pattern>
       <pattern v-if="ruling" id="bed-paper-grid" :x="ruling.left" :y="ruling.top" :width="ruling.width" :height="ruling.height" patternUnits="userSpaceOnUse">
         <path :d="'M'+ruling.width+' 0H0V'+ruling.height" fill="none" stroke="#849f98" stroke-width=".42"/>
       </pattern>
       <pattern v-if="otherGrid" id="bed-other-grid" :x="otherGrid.x" :y="otherGrid.y" :width="otherGrid.w" :height="otherGrid.h" patternUnits="userSpaceOnUse">
         <path :d="'M'+otherGrid.w+' 0H0V'+otherGrid.h" fill="none" stroke="#92aaa8" stroke-width=".38"/>
       </pattern>
        <pattern id="bed-clip" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#f5d2be"/><path d="M-1 1l2 -2M0 4l4 -4M3 5l2 -2" stroke="#b75734" stroke-width=".5"/></pattern></defs>
      <rect v-if="printWizard&&tab==='manual'" x="-5" y="-5" :width="bed.w+10" :height="bed.h+15" rx="6" fill="#527070"/>
      <rect :width="bed.w" :height="bed.h" fill="#dae5e2"/>
      <rect :width="bed.w" :height="bed.h" fill="url(#bed-grid)" stroke="#667e7b" stroke-width=".7"/>
      <rect :x="stand.w" :width="bed.w-stand.w" :height="topReach" class="blind-zone"/>
      <rect data-bed-blind-left :width="stand.w" :height="stand.h" class="blind-zone"/>
      <g v-if="otherPage" data-bed-other-page>
        <rect :x="otherPage.x" :y="otherPage.y" :width="otherPage.w" :height="otherPage.h" rx="1.5" fill="#e6e9dd" stroke="#627d77" stroke-width=".8"/>
        <rect v-if="otherGrid" :x="otherPage.x" :y="otherPage.y" :width="otherPage.w" :height="otherPage.h" fill="url(#bed-other-grid)"/>
        <line v-if="otherRedLine" v-bind="otherRedLine" stroke="#ba6876" stroke-width=".75"/>
      </g>
      <rect v-if="showSheet&&printWizard&&tab==='manual'" :x="paperRect.x" :y="paperRect.y" :width="paperRect.w" :height="paperRect.h"
        rx="1.5" fill="#fffdf2" stroke="#257971" stroke-width="1.3" data-bed-active-page/>
      <rect v-else-if="showSheet" :x="paperRect.x" :y="paperRect.y" :width="paperRect.w" :height="paperRect.h" fill="white" stroke="#668389" stroke-width=".8"/>
      <g v-if="showSheet" :transform="transform">
        <rect v-if="ruling" :width="sheet.w" :height="sheet.h" fill="url(#bed-paper-grid)"/>
        <g v-if="redField&&redField.width>0" data-bed-red-field><title>Красное поле · {{redField.width}} мм</title>
          <rect :x="redField.side==='left'?0:redField.x" :y="redField.top" :width="redField.width" :height="redField.bottom-redField.top" fill="#e84c62" fill-opacity=".16"/>
          <line :x1="redField.x" :x2="redField.x" :y1="redField.top" :y2="redField.bottom" stroke="#bb3049" stroke-width="1.6" vector-effect="non-scaling-stroke"/>
        </g>
        <path :d="paperShade" class="blind-zone" fill-rule="evenodd" data-bed-paper-shade/>
        <rect :x="margins.left" :y="margins.top" :width="sheet.w-margins.left-margins.right" :height="sheet.h-margins.top-Math.max(margins.bottom,pageDoc.bedBottomInset??0)" fill="none" stroke="#378488" stroke-dasharray="2 1.5" stroke-width=".6"/>
        <g ref="ink" stroke="#223d60" fill="none" data-bed-ink=""></g>
        <g v-if="showPaperTop" data-paper-top aria-hidden="true">
          <path :d="`M2 3H${sheet.w-2}`" stroke="#17645b" stroke-width="1.7"/>
          <rect :x="sheet.w/2-28" y="6" width="56" height="12" rx="4" fill="#e1f0eb"/>
          <text :x="sheet.w/2" y="14.5" text-anchor="middle" font-size="7" fill="#154d45">{{pageSide?'Верх страницы':'Верх листа'}}</text>
        </g>
      </g>
      <rect v-if="strip" data-bed-clamp="" :x="strip.x" :y="strip.y" :width="strip.w" :height="strip.h" fill="url(#bed-clip)" fill-opacity=".75" stroke="#a74625" stroke-width=".4"/>
      <g v-if="showSheet&&marker" :transform="'translate('+marker.x+' '+marker.y+')'" data-line-start><path d="M-3 0H3M0 -3V3" stroke="white" stroke-width="1.7"/><path d="M-3 0H3M0 -3V3" stroke="#a93543" stroke-width=".75"/></g>
      <g v-if="showSheet&&contactOpen&&contactTarget" :transform="'translate('+contactTarget.x+' '+contactTarget.y+')'" data-contact-target>
        <title>Пробный кружок · 2 мм</title>
        <circle r="4" fill="#fffdf2" stroke="#7350a0" stroke-width="1" stroke-dasharray="1.8 1.2"/>
        <circle r="1" fill="none" stroke="#7350a0" stroke-width=".65"/>
      </g>
      <g v-if="(showSheet||calibratingPen)&&!plotterBusy" :transform="'translate('+penPosition.x+' '+penPosition.y+')'" data-pen-position :aria-label="penNote" tabindex="0">
        <title>{{penNote}}</title>
        <g v-if="guidePen" class="placement-label" aria-hidden="true">
          <path d="M-54 0h43m-6-4 6 4-6 4M0 45v-34m-4 6 4-6 4 6" fill="none" stroke="#17645b" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="-174" y="-28" width="149" height="20" rx="4" fill="#19383e"/>
          <text x="-99" y="-14" text-anchor="middle" fill="#f0faf8" font-size="11" font-weight="600">{{stopGuide?'Верхний правый упор':'Старт и возврат'}}</text>
        </g>
        <circle r="5.3" fill="#a3e6d9" fill-opacity=".55" stroke="#216c69" stroke-width="1" :class="{'pen-pulse':guidePen}"/>
        <circle r="1.3" fill="#163d42"/>
        <g :class="{'place-pen':guidePen}"><use href="#bed-pen-shape"/></g>
      </g>
      <g v-if="tab==='ruler'">
        <path v-if="offset" :d="'M'+(-offset.x)+' '+(-offset.y)+'V0H0'" fill="none" stroke="#70579c" stroke-width="1" stroke-dasharray="2 1"/>
        <circle v-if="offset" :cx="-offset.x" :cy="-offset.y" r="2.3" fill="#70579c"/>
        <path d="M-3 0H3M0 -3V3" stroke="#a93543" stroke-width="1"/>
      </g>
      <g v-if="tab==='trial'"><polyline :points="path" fill="none" stroke="#087b70" stroke-width="1.2"/><circle :cx="cursor.x" :cy="cursor.y" r="2.3" fill="#9c382b"/></g>
    </svg><figcaption>
      <template v-if="calibratingPen">Проба подъёма · вид на стол сверху</template>
      <template v-else-if="printing&&tab==='manual'">{{pageHeading}}{{pageDoc.spread?(pageDoc.spread.side==='upper'?' · сверху на столе':' · снизу на столе'):''}}</template>
      <template v-else>{{tab==='ruler'?'Крест — ноль сетки, точка — ориентир кончика':showSheet?'Сетка стола · клетка 10 мм':'210 × 300 мм · клетка 10 мм'}}</template>
      <span v-if="showSheet" class="pen-note">{{penNote}}</span>
      <span v-if="showSheet&&!deviceSetup&&unreachableOuter>.05" class="pen-note">У наружного края {{mm(unreachableOuter)}} мм вне хода пера.<template v-if="unreachableWriting"> Из них {{unreachableWriting}}</template></span>
      <span v-if="showSheet&&!deviceSetup&&pageDoc.format==='a4'&&pageReach.y>.05" class="pen-note">От верхнего края листа {{mm(pageReach.y)}} мм вне хода пера.</span>
    </figcaption></figure>
      <section v-if="!deviceSetup&&(showSheet||calibratingPen)" class="map-legend" aria-label="Обозначения схемы">
      <h3>Обозначения схемы</h3>
      <ul class="map-key">
        <li><i class="key-blind" aria-hidden="true"/>Вне хода пера</li>
        <li v-if="strip"><i class="key-clip" aria-hidden="true"/>Зажим</li>
        <li v-if="showSheet&&redField"><i class="key-red" aria-hidden="true"/>Красное поле · {{redField.width}} мм</li>
        <li v-if="showSheet"><i class="key-area" aria-hidden="true"/>Область письма</li>
        <li v-if="marker"><i class="key-start" aria-hidden="true">+</i>Первый штрих</li>
        <li v-if="showSheet&&contactOpen&&contactTarget"><i class="key-contact" aria-hidden="true"/>Пробный кружок</li>
        <li><svg viewBox="-19 -29 24 33" aria-hidden="true"><use href="#bed-pen-shape"/></svg>Ручка</li>
      </ul></section>
    </div>
    <section ref="focusedStepHeading" class="bed-controls">
      <template v-if="tab==='manual'">
        <PlotterControls :archive-page="archivePage" :advanced="advanced" :profile="profile" :side="pageSide" :face="contactFace??''" :ready="sheetReady&&!!preparedJob"
          :problem="jobError||problem||pages.issues[0]||('Нет начертаний: '+pages.absent.join(' '))" :page="index+1"
          :pages="pages" :last-page="lastPage" :single-page="singlePage" @handwriting="emit('handwriting')" :strokes="preparedJob?.strokes" :make-job="printRequest" :right-job="rightJob" :contact-probe="contactProbe" :same-job="sameJob" :paper-ready="paperReady" :print-held="printHeld"
          :step="printStep" :placement-heading="placementHeading" :placement-steps="placementSteps" :turned-spread="turnedSpread"
          @next="nextPrintPage" @history="emit('history')" @done="emit('close')" @settings="tab='sheet'" @requested="(job,speed,right)=>emit('requested',job,speed,right)" @started="emit('started')" @rejected="emit('rejected')"
          @confirm-paper="confirmPaper" @guide="guideOpen=true" @hold-print="holdPrint" @step="selectPrintStep($event,true)" @contact-panel="contactOpen=$event" @use-stop="byStop=$event">
          <template #edited><slot name="edited"/></template>
          <template #route="{busy}">
            <label v-if="doc.text.trim()" class="check">
              <input type="checkbox" v-model="doc.snakeRows" :disabled="busy" @change="holdPrint">
              Печатать строки змейкой
            </label>
            <p v-if="doc.snakeRows" class="meta">Каждая вторая строка пишется справа налево. Проверьте на черновике, как пишет ручка при обратном ходе.</p>
          </template>
          <template v-if="pageSide&&hasOffset&&problem">
            <p>Проверьте поправку печати для этой стороны.</p>
            <PrintAlignment :doc="doc" :side="pageSide" :profile="paperProfile" expanded/>
          </template>
        </PlotterControls>
      </template>
      <template v-if="tab==='trial'||tab==='sheet'">
      <div class="dimension-pair"><label class="field">Зажим<select :value="profile.edge" @change="setEdge"><option v-for="(label,k) of edges" :key="k" :value="k">{{label}}</option></select></label>
        <label v-if="profile.edge!=='none'" class="field">Выступ, мм<input type="number" min="1" max="100" step=".1" :value="profile.depth" @change="setDepth"></label></div>
      <p v-if="advanced" class="bed-free">Свободно по сетке <strong>{{free.w}} × {{free.h}} мм</strong></p>
      <p v-if="advanced" class="meta">Без зажима кончик ручки не достаёт до первых {{stand.w}} мм слева и {{topReach}} мм сверху.</p>
      </template>
      <RulerCalibration v-if="tab==='ruler'" :offset="offset" :default-measurement="profile.rulerOffset===undefined" @save="setOffset" @clear="setOffset()" @restore="user.bed={...profile,rulerOffset:undefined}"/>
      <template v-else-if="tab==='sheet'">
        <h3>{{doc.format==='notebook'?'Тетрадь':doc.format.toUpperCase()}} · лист {{index+1}} из {{pages.count}}</h3>
        <div v-if="pages.count>1" class="dimension-pair" aria-label="Просмотр страниц задания">
          <button class="quiet" :disabled="index<=firstIndex" @click="jobNotice='';selectPage(index-1)">Предыдущая страница</button>
          <button class="quiet" :disabled="index+1>=lastPage" @click="jobNotice='';selectPage(index+1)">Следующая страница</button>
        </div>
        <PrintAlignment v-if="pageSide" :doc="doc" :side="pageSide" :profile="paperProfile" :expanded="hasOffset&&!!problem"/>
        <p v-if="paperProfile" class="meta">Выбрана тетрадь «{{paperProfile.name}}». Чтобы изменить размеры, откройте «Бумага → Мои тетради → Свои замеры».</p>
        <template v-if="advanced">
        <button v-if="doc.format==='notebook'&&doc.notebookLayout!=='upright'" class="quiet" :disabled="!!paperProfile" @click="placeNotebook">Уложить тетрадь вертикально</button>
        <div v-if="doc.format==='notebook'&&doc.notebookLayout!=='upright'" class="dimension-pair"><button class="quiet" :disabled="!!paperProfile&&doc.orientation!=='portrait'" @click="placeSide('upper')">Правая страница · сверху на столе</button><button class="quiet" :disabled="!!paperProfile&&doc.orientation!=='portrait'" @click="placeSide('lower')">Левая страница · снизу на столе</button></div>
        <template v-if="pageDoc.spread&&placement.rotated&&placement.turn==='left'">
          <div class="dimension-pair"><label class="field">Сгиб Y, мм<input type="number" step=".1" :value="pageDoc.spread.foldY" @change="measureSide('foldY',$event,0,300)"></label>
          <label class="field">Первая полная линия X, мм<input type="number" step=".1" :value="pageDoc.spread.firstRuleX" @change="measureSide('firstRuleX',$event,-150,200)"></label></div>
          <label class="field">От наружного края до красного поля, мм<input type="number" step=".1" :disabled="!!paperProfile" :value="pageDoc.spread.outerMargin" @change="measureSide('outerMargin',$event,0,100)"></label>
          <label class="field">Красная линия Y по шкале стола, мм<input type="number" step=".1" :disabled="!!paperProfile" :value="mm(spreadRedY)" @change="setSpreadRed"></label>
          <label v-if="pageDoc.spread.side==='upper'&&pageDoc.spread.outerMargin>0" class="field">Слепая полоса за красной линией, мм
            <input type="number" min="0" :max="sheet.w-pageDoc.spread.outerMargin" step=".1" :value="mm(Math.max(0,unreachableOuter-pageDoc.spread.outerMargin))" @change="setRightBlindWidth">
          </label>
          <p class="meta">Если полоса расходится с замером, уточните Y сгиба или ширину слепой полосы. Эти параметры задают положение тетради на столе.</p>
          <button v-if="paperProfile&&doc.spread&&!doc.spread.alignToBody" class="link-btn" @click="saveSpreadPlacement">Сохранить укладку в профиль</button>
          <p v-if="placementNotice" class="meta" role="status">{{placementNotice}}</p>
        </template>
        <label v-if="doc.format==='notebook'&&!placement.rotated" class="field">Красная линия X по сетке стола, мм<input type="number" step=".1" :disabled="!!paperProfile" :value="mm(redLineX)" @change="setRedLine"></label>
        <p v-if="doc.format==='notebook'&&!placement.rotated" class="meta">Для текста оставляется 1,5 мм перед полем. Верхние {{topReach}} мм стола оставляем свободными.</p>
        <p v-if="!placement.rotated" class="meta">Левый край листа — на X{{mm(placement.x)}}. {{pageGrid(pageDoc)?'Первую полную горизонталь совместите с Y'+mm(placement.y+pageGrid(pageDoc)!.top)+'.':'Верхний край — на Y'+mm(placement.y)+'.'}}</p>
        <label class="field">Что выставить по линейке<select :value="placement.anchor??'paper'" @change="changeAnchor"><option value="paper">Угол листа</option><option value="firstLine">Начало первой строки</option></select></label>
        <p class="meta">{{enteringStart?(pageGrid(pageDoc)?'Координаты начала строки сдвигают весь лист.':'Координаты начала строки меняют поля текста.'):'Отсчёт от верхнего левого угла сетки.'}}</p>
        <div class="dimension-pair"><label class="field">От левого края, мм<input type="number" step=".1" :value="mm(reading.x)" @change="move('x',$event)"></label>
          <label class="field">От верха, мм<input type="number" step=".1" :value="mm(reading.y)" @change="move('y',$event)"></label></div>
        <button v-if="enteringStart&&!pageGrid(pageDoc)" class="link-btn" :disabled="!!paperProfile" @click="useNotebookMark">Лист от нуля, строка на {{notebookStart.x}} × {{notebookStart.y}} мм</button>
        <p v-if="placementError" class="warning" role="alert">{{placementError}}</p>
        <p v-if="cornerStart" class="meta" data-corner-start>Начало строки от угла каретки: X {{mm(cornerStart.x)}} · Y {{mm(cornerStart.y)}} мм</p>
        <button v-else class="link-btn" @click="tab='ruler'">Привязать линейку к каретке</button>
        <label v-if="doc.notebookLayout!=='upright'" class="field">Верх страницы<select :value="placement.rotated?(placement.turn??'right'):'0'" :disabled="!!paperProfile" @change="rotate"><option value="0">Вверх</option><option value="left">Влево</option><option value="right">Вправо</option></select></label>
        <button class="link-btn" :disabled="!!paperProfile" @click="delete doc.bedPlacement;delete doc.spread;placementError=''">{{doc.format==='a4'&&doc.orientation==='portrait'?'Укладка A4 по умолчанию':'Центрировать автоматически'}}</button>
        </template>
        <p class="bed-result" :class="{warning:bounds&&problem}" role="status">
          {{problem || 'Штрихи помещаются в свободную часть сетки.'}}
        </p>
        <p v-if="!contains(gridRect,paperRect)" class="meta">Часть листа выступает за размеченный стол.</p>
        <button v-if="canFit&&!enteringStart" class="quiet" @click="fit">Подогнать поля под стол</button>
        <p v-if="!advanced" class="meta">Для точной укладки, настройки линейки и сохранения задания выберите «Расширенный».</p>
        <button v-if="advanced&&offset" class="quiet" :disabled="!canExport" @click="exportPlaced">SVG от угла каретки</button>
        <button v-if="advanced" :class="printing?'quiet':'primary'" :disabled="!sheetReady" @click="downloadJob">Сохранить файл задания</button>
        <p v-if="jobNotice" class="meta" role="status">{{jobNotice}}</p>
      </template>
      <template v-else-if="tab==='trial'">
        <label class="field">Проба<select v-model="trial"><option value="x">Ось X · 2 мм и возврат</option><option value="y">Ось Y · 2 мм и возврат</option><option value="square">Квадрат 20 × 20 мм</option></select></label>
        <p class="bed-result">Показ начинается в 10 клетках вправо и 15 вниз от верхнего левого угла.</p>
        <button class="quiet" @click="playing?stop():play()">{{playing?'Остановить показ':'Показать путь на экране'}}</button>
        <p class="meta">{{profile.axes?.x&&profile.axes?.y?'Путь показан по записанным направлениям обеих осей.':profile.axes?.x||profile.axes?.y?'Направление второй оси условное до проверки.':'По исходным замерам шаг +X идёт вправо, +Y — вниз при зажиме слева.'}} Физическую пробу выполняет локальный агент с пустым держателем.</p>
        <details class="bed-notebook"><summary>Записать направления осей</summary><p>Укажите, куда пошёл пустой держатель при первом шаге по каждой оси. Смотрите на стол как на книжный A4 с зажимом слева.</p>
          <div class="dimension-pair"><label v-for="axis of axes" :key="axis" class="field">Шаг +{{axis.toUpperCase()}}
            <select :value="profile.axes?.[axis]??''" @change="recordDirection(axis,$event)"><option value="">Ещё не проверен</option><option v-for="(label,k) of directions" :key="k" :value="k">{{label}}</option></select></label></div>
        </details>
      </template>
    </section>
  </div>
  <footer v-if="printing&&tab==='manual'&&!deviceSetup" class="bed-footer">
    <button v-if="doc.format!=='notebook'&&!turnedSpread" class="link-btn" :disabled="plotterBusy" @click="tab='sheet'">Настройки стола</button>
    <details v-else class="paper-tools" :open="editingFirst" @toggle="editingFirst=($event.target as HTMLDetailsElement).open">
      <summary>Бумага и стол</summary>
      <fieldset v-if="doc.format==='notebook'" :disabled="plotterBusy"><FirstNotebookPage :doc="doc" :bed="user.bed" @change="selectPage(firstIndex);editingFirst=false"/></fieldset>
      <div class="tools-links">
        <button v-if="advanced&&doc.format==='notebook'&&doc.notebookLayout!=='upright'&&!pageDoc.spread?.alignToBody" class="link-btn" :disabled="plotterBusy" @click="placeSide(notebookSide(doc,index)==='left'?'lower':'upper',{alignToBody:true})">Уложить по краям корпуса</button>
        <button v-if="doc.format==='notebook'" class="link-btn" :disabled="plotterBusy" @click="guideOpen=true">Как уложить тетрадь</button>
        <button class="link-btn" :disabled="plotterBusy" @click="tab='sheet'">Настройки стола</button>
      </div>
    </details>
  </footer>
  <footer v-else-if="tab==='sheet'&&doc.format==='notebook'" class="bed-footer">
    <button class="link-btn" @click="guideOpen=true">Как уложить тетрадь</button>
  </footer>
</dialog></template>
<style scoped>
.bed-dialog>.welcome-head{display:flex;gap:12px;flex-wrap:wrap}
.welcome-head>div:first-child{flex:1;min-width:0;overflow-wrap:anywhere}
.mode-switch{display:flex;align-items:center;gap:2px;padding:3px;border:1px solid var(--line);border-radius:11px;background:var(--board)}
.mode-switch button{padding:6px 10px;border-radius:8px;font-size:.82rem;font-weight:600;color:var(--muted)}
.mode-switch button[aria-pressed=true]{background:var(--surface);color:var(--accent);box-shadow:0 1px 4px #17282f18}
@media(max-width:640px){
  .mode-switch{order:1;flex-basis:100%}
  .mode-switch button{flex:1;min-height:32px}
}
.bed-dialog{width:min(800px,96vw)}.bed-dialog>.welcome-head{align-items:flex-start;margin:0 0 1.25rem}
.bed-dialog.print-wizard{width:min(1000px,96vw)}
.bed-dialog>.welcome-head h2{font-size:clamp(1.35rem,2.6vw,1.7rem);line-height:1.15;margin:0}
.bed-dialog>.welcome-head p{margin:.35rem 0 0}
.print-document{font-size:.94rem;color:var(--muted)}
.print-steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.6rem;padding:0;margin:0 0 1.25rem;list-style:none}
.print-steps button{width:100%;min-height:2.55rem;border-top:3px solid var(--line);padding:.4rem .55rem;text-align:left;font:inherit;font-size:.9rem;color:var(--muted);border-radius:0 0 .45rem .45rem}
.print-steps button:hover:enabled{background:var(--board)}
.print-steps button[aria-current="step"]{border-color:var(--accent);background:var(--tint);font-weight:700;color:var(--text)}
.print-steps button:disabled{opacity:.8}
.bed-dialog .print-layout{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:clamp(.85rem,2.25vw,1.75rem)}
.print-layout .bed-controls{padding:clamp(.85rem,2vw,1.4rem);border:1px solid var(--line);border-radius:12px;background:var(--surface)}
.print-layout .bed-map{height:clamp(220px,42dvh,400px);background:var(--board)}
.print-layout figure figcaption{font-weight:600;color:var(--text);margin:.65rem 0;text-align:left}
.print-page,.page-picker{display:flex;align-items:center;gap:.6rem;flex-wrap:wrap}
.print-page{margin:0 0 .8rem}
.page-picker{font-size:.9rem;font-weight:600}
.page-picker select{width:auto;min-height:2.35rem;color:var(--accent);border-color:var(--accent)}
.paper-tools,.map-legend{width:100%;color:var(--muted);font-size:.85rem}.paper-tools>summary{cursor:pointer;padding:.3rem 0;width:fit-content}
.map-legend{padding:.6rem .75rem;border:1px solid var(--line);border-radius:.65rem;background:var(--board)}
.map-legend h3{font-size:.82rem;color:var(--text);margin-bottom:.4rem}
.paper-tools>fieldset{padding:0;margin:.75rem 0 0;border:0}.tools-links{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;margin:.65rem 0 0}
.bed-footer{display:flex;gap:1.2rem;flex-wrap:wrap;border-top:1px solid var(--line);padding-top:1rem;margin-top:1.25rem}
.back-row{margin-bottom:.75rem}.tool-picker{max-width:25rem;margin-bottom:1rem}
.print-back{position:sticky;top:0;z-index:2;background:var(--surface);padding:.45rem 0;border-bottom:1px solid var(--line)}
@media(min-width:621px) and (max-height:680px){
  .print-layout .bed-map{height:clamp(156px,33dvh,215px)}
  .print-steps,.print-wizard.bed-dialog>.welcome-head{margin-bottom:.9rem}
}
@media(max-width:620px){.bed-dialog .print-layout{grid-template-columns:1fr}.print-layout .bed-preview{order:2}.print-layout .bed-map{height:clamp(260px,40dvh,320px)}}
.blind-zone{fill:#667982;fill-opacity:.36}
.pen-note{display:block;margin-top:.25rem;font-size:.8rem;font-weight:400;color:var(--muted);text-wrap:balance}
.map-key{display:flex;flex-wrap:wrap;gap:.4rem .85rem;padding:0;margin:0;list-style:none;font-size:.8rem;line-height:1.3}
.map-key li{display:flex;align-items:center;gap:.55rem}
.map-key i,.map-key svg{display:block;flex:none;width:1.15rem}
.map-key i{height:.75rem;border-radius:2px}
.map-key svg{height:1.15rem}
.key-blind{background:#99a9ae}
.key-contact{border:1.5px dashed #7350a0;border-radius:50%}
.key-clip{background:repeating-linear-gradient(135deg,#f2c9ae 0 3px,#a45233 3px 4px)}
.key-area{border:1.5px dashed #378488}
.key-red{background:#e84c6229;border-right:2px solid #bb3049}
.map-key .key-start{color:#a93543;font-style:normal;font-size:1rem;font-weight:750;line-height:.75rem;text-align:center}
@media(prefers-reduced-motion:no-preference){
  .place-pen{animation:place-bed-pen 2.4s ease-in-out infinite}
  .pen-pulse{animation:bed-target-ring 2.4s ease-out infinite}
}
@keyframes place-bed-pen{0%,100%{transform:translate(-3px,-5px)}45%,72%{transform:translate(0,0)}}
@keyframes bed-target-ring{0%,40%,100%{transform:scale(.9);opacity:.9}75%{transform:scale(1.4);opacity:.4}}
</style>
