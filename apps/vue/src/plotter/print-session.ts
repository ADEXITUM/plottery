import {provide,computed,reactive,ref,shallowRef,watch} from 'vue'
import {useStudio} from '../data/store'
import type {LetterDocument,Records} from '../data/model'
import {typeset} from '../rendering/pages'
import {savedRenderHand} from '../handwriting/engine'
import {plotter,dismissedPlotterRun,silencePage,restoreInterruption} from './controller'
import {usePrintArchive,printSeries} from './print-archive'

export function usePrintSession(indexNow:()=>number,count:()=>number,turnPage:(index:number)=>void,
  returnToEditor:()=>void,openHistory:()=>void){
  restoreInterruption()
  const store=useStudio(),doc=store.state.document
  const bedOpen=ref(false)
  const printing=ref(false)
  const singlePage=ref(false)
  function showBed(print=false,single=false){
    singlePage.value=single
    printing.value=print
    bedOpen.value=true
  }
  const printCopy=shallowRef<Records>(),copyPage=ref(0)
  const {track:trackPrint,series,resetSeries}=usePrintArchive()
  provide(printSeries,series)
  const localPrinting=shallowRef<{id:LetterDocument['id'];before:number;page:number}>()
  const printLocked=computed(()=>bedOpen.value&&!!localPrinting.value&&localPrinting.value.id===doc.id)
  let requestedPrintRecords=''
  function requestCurrentPrint(job:string,speed:'standard'|'fast',right?:string) {
    localPrinting.value={id:doc.id,before:plotter.value?.run??0,page:indexNow()+1}
    requestedPrintRecords=JSON.stringify(store.state)
    void trackPrint(job,speed,store.state,right)
  }
  watch(plotter,status=>{
    const job=localPrinting.value
    if(!job||!status||status.run<=job.before)return
    if(!status.busy)localPrinting.value=undefined
    else if(status.spread?.leftParked&&status.page!==job.page)localPrinting.value={...job,page:status.page}
  },{flush:'sync'})
  const printedEditorRecords=shallowRef('')
  function rememberPrint(source?:Records){
    // A series can continue from a local snapshot after edits. Keep the link to
    // the editable original for every subsequent page, even with the wizard closed.
    printedEditorRecords.value=source?JSON.stringify(source):requestedPrintRecords
    requestedPrintRecords=''
  }
  function dismissPrevious(){
    silencePage()
    dismissedPlotterRun.value=plotter.value?.run
  }
  const editedSincePrint=computed(()=>{
    if(!printedEditorRecords.value||plotter.value?.phase!=='print'||plotter.value.busy)return false
    const sent=JSON.parse(printedEditorRecords.value) as Records
    return sent.document.id===doc.id&&(JSON.stringify(sent.document)!==JSON.stringify(doc)||
      JSON.stringify(sent.handwriting)!==JSON.stringify(store.state.handwriting))
  })
  function continueEdited(){
    const status=plotter.value
    if(!status||status.busy)return
    dismissPrevious()
    returnToEditor()
    turnPage(Math.min(count()-1,status.singlePage?status.page-1:status.page))
    showBed(true,!!status.singlePage)
  }
  function showPrintHistory(){
    silencePage()
    bedOpen.value=false
    printCopy.value=undefined
    openHistory()
  }
  function resumePrint(){
    returnToEditor()
    const index=(plotter.value?.page??1)-1
    const saved=printedEditorRecords.value&&printedEditorRecords.value!==JSON.stringify(store.state)
      ?reactive(JSON.parse(printedEditorRecords.value) as Records):undefined
    singlePage.value=!!plotter.value?.singlePage
    if(saved){
      printCopy.value=saved
      copyPage.value=index
    }else{
      turnPage(index)
      showBed(true,singlePage.value)
    }
  }
  const copyPages=computed(()=>{
    const r=printCopy.value
    if(!r)return
    return typeset(r.document,savedRenderHand(r.handwriting),r.user.bed)
  })
  async function printCurrent(scope:'document'|'page',selection=indexNow()) {
    const single=scope==='page'
    const index=single?selection:0
    if(!Number.isInteger(index)||index<0||index>=count())return
    if(plotter.value?.busy){resumePrint();return}
    if(plotter.value?.phase==='print')dismissPrevious()
    resetSeries()
    turnPage(index)
    showBed(true,single)
  }
  return {
    bedOpen,printing,singlePage,showBed,printCopy,copyPage,copyPages,
    trackPrint,localPrinting,printLocked,requestCurrentPrint,rememberPrint,showPrintHistory,
    resumePrint,printCurrent,editedSincePrint,continueEdited,
  }
}
