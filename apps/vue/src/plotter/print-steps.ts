import {computed,nextTick,onBeforeUnmount,ref,useTemplateRef,watch,type Ref} from 'vue'
import {plotter,dismissedPlotterRun} from './controller'

export const printSteps=[{id:'device',label:'Плоттер'},{id:'paper',label:'Укладка бумаги'},{id:'print',label:'Печать'}] as const
type PrintStep=typeof printSteps[number]['id']

export type TableTab='sheet'|'trial'|'ruler'|'manual'

export function usePrintGuard(){
  const printHeld=ref(false)
  let releasePrint:ReturnType<typeof setTimeout>
  // Physical confirmation and the start button can occupy the same pixels.
  function holdPrint(){
    printHeld.value=true
    clearTimeout(releasePrint)
    releasePrint=setTimeout(()=>{printHeld.value=false},800)
  }
  onBeforeUnmount(()=>clearTimeout(releasePrint))
  return {printHeld,holdPrint}
}

export function usePrintSteps(tab:Ref<TableTab>,index:()=>number,turn:(n:number)=>void,
  placementKey:Readonly<Ref<string>>,sameJob:Readonly<Ref<boolean>>){
  const plotterBusy=computed(()=>!!plotter.value?.busy)
  const confirmedPlacement=ref('')
  const paperReady=computed(()=>confirmedPlacement.value===placementKey.value)
  const {printHeld,holdPrint}=usePrintGuard()
  function confirmPaper() {
    if(plotter.value?.phase==='stopped')dismissedPlotterRun.value=plotter.value.run
    holdPrint()
    confirmedPlacement.value=placementKey.value
    selectedPrintStep.value='print'
  }
  async function nextPrintPage() {
    const next=index()+1
    holdPrint()
    turn(next)
    await nextTick()
    if(index()===next)confirmPaper()
  }
  const selectedPrintStep=ref<PrintStep>()
  const deviceReady=computed(()=>!!(plotter.value?.port&&plotter.value.bound&&plotter.value.liftReady))
  const printStep=computed(()=>{
    if(selectedPrintStep.value)return selectedPrintStep.value
    if(!deviceReady.value)return 'device'
    if(paperReady.value||(sameJob.value&&plotter.value?.phase==='print')||
      (plotterBusy.value&&plotter.value?.page===index()+1&&['print','stopping'].includes(plotter.value.phase)))return 'print'
    return 'paper'
  })
  const focusedStepHeading=useTemplateRef<HTMLElement>('focusedStepHeading')
  watch(()=>plotter.value?.phase,phase=>{
    if(phase?.toLowerCase().endsWith('stopped')||phase==='error'){
      confirmedPlacement.value=''
      selectedPrintStep.value=undefined
    }
  })
  watch(deviceReady,ready=>{
    if(!ready)confirmedPlacement.value=''
    if(ready&&selectedPrintStep.value==='device')selectedPrintStep.value=undefined
  })
  async function selectPrintStep(step:PrintStep,focusPanel=false){
    if(plotterBusy.value)return
    selectedPrintStep.value=step
    tab.value='manual'
    if(focusPanel){
      await nextTick()
      focusedStepHeading.value?.querySelector<HTMLElement>('h3')?.focus({preventScroll:true})
    }
  }
  return {deviceReady,paperReady,printHeld,holdPrint,confirmPaper,nextPrintPage,selectedPrintStep,printStep,selectPrintStep}
}
