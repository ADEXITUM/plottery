import {inject,shallowRef,type InjectionKey} from 'vue'
import type {PlotterStatus} from './protocol'
import {webPlotter,previousInterruption} from './web'
import {isCurrentStatus} from './status'
export {jobDigest} from './status'

// The sample provides a private session to the shared controls. Only the
// mounted owner consumes its own recovery marker, never a module import.
export function createController(marker?:string){
  const plotter=shallowRef<PlotterStatus>()
  const bridgeError=shallowRef('')
  const dismissedPlotterRun=shallowRef<number>()
  function restoreInterruption(){
    const alert=previousInterruption(marker)
    if(alert)bridgeError.value=alert
  }
  function acceptStatus(next:PlotterStatus) {
    if(isCurrentStatus(plotter.value,next))plotter.value=next
  }
  const commands=webPlotter(s=>{acceptStatus(s);bridgeError.value=''},message=>{bridgeError.value=message},marker)
  function silencePage(){
    if(plotter.value?.reminder)void commands.AcknowledgePage(plotter.value.run).catch(e=>{bridgeError.value=String(e)})
  }
  return {plotter,bridgeError,dismissedPlotterRun,commands,acceptStatus,silencePage,restoreInterruption}
}

const studio=createController()
export const {plotter,bridgeError,dismissedPlotterRun,commands,acceptStatus,silencePage,restoreInterruption}=studio
export const controllerKey:InjectionKey<typeof studio>=Symbol('plotter')
export const useController=()=>inject(controllerKey,studio)
