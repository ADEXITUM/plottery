import {shallowRef} from 'vue'

import type {PlotterStatus} from './protocol'
import {webPlotter,previousInterruption} from './web'

export const commands=webPlotter(s=>{acceptStatus(s);bridgeError.value=''},message=>{bridgeError.value=message})
export const plotter=shallowRef<PlotterStatus>()
export const bridgeError=shallowRef(previousInterruption())
export function silencePage(){
  if(plotter.value?.reminder)void commands?.AcknowledgePage(plotter.value.run).catch(e=>{bridgeError.value=String(e)})
}
export const dismissedPlotterRun=shallowRef<number>()

// Go hashes the UTF-8 bytes of the request, including field order and whitespace.
export async function jobDigest(raw:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}

// A requested snapshot and a pushed event can cross on the worker channel.
export function acceptStatus(next:PlotterStatus) {
  const last=plotter.value
  if(last){
    if(next.run<last.run)return
    if(next.run===last.run){
      if(!last.busy&&next.busy)return
      if(last.phase==='stopping'&&next.busy&&next.phase!=='stopping')return
      if(last.phase==='error'&&!last.port&&next.port)return
      if(last.spread?.leftParked&&(!next.spread?.leftParked||next.page<last.page))return
      const nextSide=next.spread?.leftParked&&next.page===next.spread.leftPage+1&&last.page!==next.page
      if(!nextSide&&next.busy&&next.phase==='print'&&(next.sent<last.sent||next.acceptedMoves<last.acceptedMoves))return
      if(!nextSide&&next.busy&&next.phase==='print'&&last.returning&&!next.returning)return
    }
  }
  plotter.value=next
}
