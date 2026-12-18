import {shallowRef} from 'vue'

import type {PlotterStatus} from './protocol'
import {webPlotter,previousInterruption} from './web'
import {isCurrentStatus} from './status'
export {jobDigest} from './status'

export const commands=webPlotter(s=>{acceptStatus(s);bridgeError.value=''},message=>{bridgeError.value=message})
export const plotter=shallowRef<PlotterStatus>()
export const bridgeError=shallowRef(previousInterruption())
export function silencePage(){
  if(plotter.value?.reminder)void commands?.AcknowledgePage(plotter.value.run).catch(e=>{bridgeError.value=String(e)})
}
export const dismissedPlotterRun=shallowRef<number>()

export function acceptStatus(next:PlotterStatus) {
  if(isCurrentStatus(plotter.value,next))plotter.value=next
}
