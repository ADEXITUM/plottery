import type {PenPoint} from '../data/model'
import {strokeLength} from '../rendering/image-strokes.ts'

export type PrintSpeed='standard'|'fast'
export const defaultPrintSpeed:PrintSpeed='fast'

// Full gap from transport height to paper, measured at the trial mark.
// The uncalibrated preview assumes 5 mm. Acceleration and latency vary.
export function motionTime(lines:PenPoint[][],speed:PrintSpeed,scale=1,contact=5,park:PenPoint|null=[200,30]){
  const fast=speed==='fast'
  let ink=0,travel=0,count=0
  let previous=park
  for(const line of lines){
    if(!line.length)continue
    if(previous)travel+=Math.hypot(line[0][0]*scale-previous[0],line[0][1]*scale-previous[1])
    ink+=strokeLength(line)*scale
    const end=line.at(-1)!
    previous=[end[0]*scale,end[1]*scale]
    count++
  }
  if(!count)return {seconds:0,lifts:0,verticalSeconds:0,travelSeconds:0}
  if(park&&previous)travel+=Math.hypot(park[0]-previous[0],park[1]-previous[1])
  const vertical=2*count*contact
  const minutes=ink/(fast?5000:1800)+travel/(fast?5000:3000)+vertical/(fast?1200:600)
  return {seconds:minutes*60*1.12,lifts:count,travelSeconds:travel/(fast?5000:3000)*60*1.12,verticalSeconds:vertical/(fast?1200:600)*60*1.12}
}

export function estimateSeconds(...args:Parameters<typeof motionTime>){
  return motionTime(...args).seconds
}

export function duration(seconds:number){
  if(seconds<1)return 'менее 1 с'
  const t=Math.round(seconds),m=Math.floor(t/60),s=t%60
  return m?m+' мин '+String(s).padStart(2,'0')+' с':s+' с'
}
export function approximate(seconds:number){
  const step=seconds<60?5:15
  return '≈ '+duration(Math.max(5,Math.round(seconds/step)*step))
}
