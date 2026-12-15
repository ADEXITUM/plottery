import type {PaperMargins} from '../data/model'

type Size={width:number;height:number}
export type FigureSpace=Partial<Size>&{maxW:number;maxH:number}

export function figureSpace(w:number,h:number,margins:PaperMargins,floating:boolean){
  return {maxW:floating?w-4:w-margins.left-margins.right,maxH:floating?h-4:h-margins.top-margins.bottom}
}

export function fitFigure(drawing:Size,space:FigureSpace){
  const {maxW,maxH}=space,aspect=drawing.width/drawing.height
  const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))
  const width=clamp(space.width??(space.height===undefined?drawing.width:clamp(space.height,4,maxH)*aspect),8,maxW)
  const height=clamp(space.height??width/aspect,4,maxH)
  return {width,height,zoom:Math.min(width/drawing.width,height/drawing.height)}
}

export function sketchSize(drawing:Size,maxW:number){
  const scale=Math.min((maxW-4)/drawing.width,68/drawing.height,.36)
  return {scale,width:drawing.width*scale+2,height:Math.max(4,drawing.height*scale)+2}
}

export function imageScale(drawing:Size,space:FigureSpace){
  const size=sketchSize(drawing,space.maxW)
  return size.scale*fitFigure(size,space).zoom
}
