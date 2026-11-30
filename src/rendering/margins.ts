import type {LetterDocument,PaperMargins} from '../data/model'

export const defaultMargins:PaperMargins={left:14,right:14,top:17,bottom:10}
export const ascender=7

// Leave space for at least one line and an inline figure after changing format.
export function paperMargins(doc:Pick<LetterDocument,'margins'>,w:number,h:number):PaperMargins {
  const saved=doc.margins
  const value=(key:keyof PaperMargins,max:number)=>{
    const mm=saved?.[key]
    return Math.min(max,Math.max(0,mm!==undefined&&Number.isFinite(mm)?mm:defaultMargins[key]))
  }
  const left=value('left',w-24),top=value('top',h-24)
  return {left,top,right:value('right',w-left-24),bottom:value('bottom',h-top-24)}
}
