import type {DiagramNode} from '../data/model'

// Node centres are stored as fractions of the usable area. The box and the
// pen strokes keep their physical size when an A4 letter is changed to A5.
export const diagramHeight=56, boxWidth=34, boxHeight=13, inset=3
export const bounded=(value:number)=>Math.max(0,Math.min(1,value))
export function centre(node:Pick<DiagramNode,'x'|'y'>,width:number,height=diagramHeight) {
  return {
    x:inset+boxWidth/2+bounded(node.x)*(width-boxWidth-2*inset),
    y:inset+boxHeight/2+bounded(node.y)*(height-boxHeight-2*inset),
  }
}
export function moveBy(node:Pick<DiagramNode,'x'|'y'>,dx:number,dy:number,width:number,height=diagramHeight) {
  return {x:bounded(node.x+dx/Math.max(1,width-boxWidth-2*inset)),y:bounded(node.y+dy/Math.max(1,height-boxHeight-2*inset))}
}
export function connection(from:ReturnType<typeof centre>,to:ReturnType<typeof centre>,arrow:boolean) {
  const dx=to.x-from.x,dy=to.y-from.y
  if(Math.abs(dx)<=boxWidth && Math.abs(dy)<=boxHeight) return {shaft:'',tip:''}
  const t=1/Math.max(Math.abs(dx)/(boxWidth/2),Math.abs(dy)/(boxHeight/2))
  const endX=to.x-t*dx,endY=to.y-t*dy
  const shaft='M'+(from.x+t*dx)+' '+(from.y+t*dy)+'L'+endX+' '+endY
  let tip=''
  if(arrow) {
    const length=Math.hypot(dx,dy),ux=dx/length,uy=dy/length
    const backX=endX-2.7*ux,backY=endY-2.7*uy
    tip='M'+(backX-1.3*uy)+' '+(backY+1.3*ux)+'L'+endX+' '+endY+'L'+(backX+1.3*uy)+' '+(backY-1.3*ux)
  }
  return {shaft,tip}
}
