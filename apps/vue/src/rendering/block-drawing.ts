import {engine,type RenderHand} from '../handwriting/engine'

export function element<K extends keyof SVGElementTagNameMap>(tag:K,attrs:Record<string,string|number>={}) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag)
  for(const [key,value] of Object.entries(attrs)) node.setAttribute(key,String(value))
  return node
}
export interface BlockDrawing {width:number;height:number; description:string; error?:string; draw(interactive?:boolean):SVGGElement}
export const path=(d:string,width=.3)=>element('path',{d,fill:'none','stroke-width':width})
export function word(text:string,hand:RenderHand) {
  const {page,absent}=engine.render(text,hand)
  return {ink:page.lastElementChild!,width:Math.max(1,page.viewBox.baseVal.width-35),absent}
}
export function label(g:SVGGElement,run:ReturnType<typeof word>,x:number,y:number,scale:number,align=0) {
  const part=element('g',{transform:'translate('+(x-(14+run.width*align)*scale)+' '+(y-54*scale)+') scale('+scale+')'})
  const ink=run.ink.cloneNode(true) as SVGGElement
  ink.removeAttribute('stroke');part.append(ink);g.append(part)
}
export function invalid(description:string,error:string):BlockDrawing {
  return {width:30,height:8,description,error,draw:()=>element('g')}
}
