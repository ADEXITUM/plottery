import type {CellGrid,LetterDocument,PaperMargins} from '../data/model'

import {handwritingPercent,rulingStep} from '../data/notebook-paper'

export const defaultMargins:PaperMargins={left:14,right:14,top:17,bottom:10}
export const ascender=7
export const descender=3
export const lineBoxHeight=ascender+descender

export function firstBaseline(margins:PaperMargins,height:number,grid?:CellGrid) {
  const first=margins.top+ascender
  if(!grid) return first
  const y=grid.top+grid.height*Math.ceil((first-grid.top-.00001)/grid.height)
  return y<=height-margins.bottom-descender ? y : first
}

export function lineMetrics(doc:LetterDocument,w:number,h:number,grid?:CellGrid) {
  const margins=paperMargins(doc,w,h),bottom=h-margins.bottom,room=bottom-margins.top
  const ratio=handwritingPercent(doc)/100
  const fall=Math.min((grid?grid.height:descender)*ratio,room/3)
  const rise=Math.min((grid?2*grid.height:ascender)*ratio,room-fall)
  const first=grid?margins.top+Math.ceil(2*ratio)*grid.height:
    doc.ruling==='plain'?margins.top+rise:
      firstBaseline(margins,h)+(ratio>1?rulingStep(doc)*Math.ceil((rise-ascender)/rulingStep(doc)):0)
  const baseline=Math.min(bottom-fall,first)
  return {w,h,margins,bottom,fall,rise,baseline,scale:grid?rise/34:.18*rise/ascender}
}

// Leave space for at least one line and an inline figure after changing format.
export function paperMargins(doc:Pick<LetterDocument,'margins'>,w:number,h:number):PaperMargins {
  const saved=doc.margins
  const value=(key:keyof PaperMargins,max:number)=>{
    const mm=saved?.[key]
    return Math.min(max,Math.max(0,mm!==undefined&&Number.isFinite(mm)?mm:defaultMargins[key]))
  }
  const left=value('left',w-24),top=value('top',h-lineBoxHeight)
  return {left,top,right:value('right',w-left-24),bottom:value('bottom',h-top-lineBoxHeight)}
}
