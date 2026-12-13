import type {RenderHand} from '../handwriting/engine'
import type {Drawing,PenPoint} from '../data/model'
import {element,path,word,label,type BlockDrawing} from './block-drawing'
import {routeImageStrokes} from './image-strokes'

export const penPath=(points:PenPoint[])=>'M'+points.map(p=>p.join(' ')).join('L')
export function sketchDrawing(drawing:Drawing,hand:RenderHand,width:number):BlockDrawing {
  const scale=Math.min((width-4)/drawing.width,68/drawing.height,.36)
  const marks='marks' in drawing?drawing.marks:[]
  const labels=new Map(marks.flatMap(m=>m.kind==='label'?[[m,word(m.text,hand)] as const]:[]))
  const missing=new Set([...labels.values()].flatMap(run=>[...run.absent]))
  return {width:drawing.width*scale+2,height:Math.max(4,drawing.height*scale)+2,description:'Рисунок',
    error:missing.size?'В подписи рисунка нет начертания для '+[...missing].join(' ')+'.':undefined,
    draw(){
      const group=element('g',{'data-sketch':''}), art=element('g',{transform:'translate(1 1) scale('+scale+')'})
      if('strokes' in drawing) for(const stroke of routeImageStrokes(drawing.strokes)) art.append(path(penPath(stroke),.32/scale))
      for(const mark of marks) {
        if(mark.kind==='stroke') {
          const stroke=path(mark.d,.32/scale)
          stroke.setAttribute('transform',mark.transform);art.append(stroke)
        } else {
          const line=labels.get(mark)!,part=element('g',{transform:mark.transform})
          label(part,line,mark.x,mark.y,Math.min(mark.size/34,mark.width/line.width),mark.align);art.append(part)
        }
      }
      group.append(art);return group
    }}
}
