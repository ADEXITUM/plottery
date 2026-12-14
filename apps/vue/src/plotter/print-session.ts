import {provide,computed,reactive,ref,shallowRef,watch,onMounted,onBeforeUnmount} from 'vue'
import {useStudio} from '../data/store'
import type {LetterDocument,Records} from '../data/model'
import {readDocumentFile} from '../data/document-file'
import {typeset} from '../rendering/pages'
import {savedRenderHand} from '../handwriting/engine'
import {desktop,observePlotter,plotter,dismissedPlotterRun,silencePage} from './desktop'
import {usePrintArchive,printSeries} from './print-archive'

export function usePrintSession(indexNow:()=>number,count:()=>number,turnPage:(index:number)=>void,
  returnToEditor:()=>void,openHistory:()=>void,closeOverlays:()=>void){
  const store=useStudio(),doc=store.state.document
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
  let lastPrintSource:Records|undefined,restoredLocal:Records|undefined
  const {track:trackPrint,series,resetSeries}=usePrintArchive()
  provide(printSeries,series)
  const localPrinting=shallowRef<{id:LetterDocument['id'];before:number;page:number}>()
  const printLocked=computed(()=>bedOpen.value&&!!localPrinting.value&&localPrinting.value.id===doc.id)
  let requestedPrintRecords=''
  function requestCurrentPrint(job:string,speed:'standard'|'fast') {
    localPrinting.value={id:doc.id,before:plotter.value?.run??0,page:indexNow()+1}
    requestedPrintRecords=JSON.stringify(store.state)
    void trackPrint(job,speed)
  }
  watch(plotter,status=>{
    const job=localPrinting.value
    if(job&&status&&status.run>job.before&&!status.busy)localPrinting.value=undefined
  },{flush:'sync'})
  const printedEditorRecords=shallowRef('')
  function rememberPrint(source?:ReturnType<typeof readDocumentFile>){
    // A series can continue from a local snapshot after edits. Keep the link to
    // the editable original for every subsequent page, even with the wizard closed.
    const fromLocal=source&&source===restoredLocal
    lastPrintSource=fromLocal?undefined:source
    printedEditorRecords.value=fromLocal?JSON.stringify(source):source?'':requestedPrintRecords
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
    browserPrint.value=undefined
    openHistory()
  }
  function resumePrint(){
    returnToEditor()
    const index=(plotter.value?.page??1)-1
    restoredLocal=printedEditorRecords.value&&printedEditorRecords.value!==JSON.stringify(store.state)
      ?reactive(JSON.parse(printedEditorRecords.value) as Records):undefined
    const saved=lastPrintSource??restoredLocal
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
    return typeset(r.document,savedRenderHand(r.handwriting),r.user.bed)
  })
  async function receiveBrowserPrint() {
    try {
      const raw=await desktop?.TakeBrowserPrint()
      if(!raw)return
      const records=readDocumentFile(raw)
      resetSeries()
      bedOpen.value=false;closeOverlays()
      if(plotter.value?.phase==='print'&&!plotter.value.busy)dismissPrevious()
      browserPrint.value=reactive(records)
      const request=JSON.parse(raw)
      singlePage.value=request.singlePage===true
      browserPage.value=Math.min(Math.max(0,Number(request.page)||0),browserPages.value!.count-1)
    } catch(e){browserPrint.value=undefined;printProblem.value=String(e)}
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
    const index=single?indexNow():0
    if(desktop){
      if(plotter.value?.busy){resumePrint();return}
      if(plotter.value?.phase==='print')dismissPrevious()
      resetSeries()
      turnPage(index)
      showBed(true,single)
      return
    }
    if(sendingPrint.value)return
    sendingPrint.value=true;printProblem.value='';printNotice.value=''
    try {
      const response=await fetch('/api/desktop-print',{method:'POST',headers:{'Content-Type':'application/json','X-Plottery-Print':'1'},
        body:JSON.stringify({format:'plottery-document',version:1,records:store.state,page:index,singlePage:single||undefined})})
      if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Для печати в настольной Plottery выберите «Мои документы → Импортировать».')
      const result=await response.json()
      if(!response.ok)throw Error(result.error)
      printNotice.value='Документ передан в Plottery. Продолжите в открывшемся окне.'
    } catch(e){printProblem.value=e instanceof Error?e.message:String(e)}
    finally{sendingPrint.value=false}
  }
  const printNotice=ref(''),printProblem=ref(''),sendingPrint=ref(false)
  return {
    bedOpen,printing,singlePage,showBed,browserPrint,browserPage,browserPages,
    trackPrint,localPrinting,printLocked,requestCurrentPrint,rememberPrint,showPrintHistory,
    resumePrint,printCurrent,printNotice,printProblem,sendingPrint,editedSincePrint,continueEdited,
  }
}
