import {element,path,word,label,type BlockDrawing} from './block-drawing'
import type {RenderHand} from '../handwriting/engine'
import type {DiagramBlock,DiagramNode} from '../data/model'
import {boxWidth,boxHeight,centre,connection,diagramHeight} from './diagram-geometry'

export function createDiagram():DiagramBlock {
  const first={id:crypto.randomUUID(),label:'Начало',x:.12,y:.28}
  const last={id:crypto.randomUUID(),label:'Итог',x:.86,y:.7}
  return {id:crypto.randomUUID(),after:null,kind:'diagram',nodes:[first,last],
    edges:[{id:crypto.randomUUID(),from:first.id,to:last.id,arrow:true}]}
}
export function addDiagramNode(diagram:DiagramBlock):DiagramNode {
  const xs=[.5,.08,.92,.3,.7],ys=[.12,.86,.5]
  const slots=ys.flatMap(y=>xs.map(x=>({x,y})))
  const position=slots.find(p=>diagram.nodes.every(n=>Math.abs(n.x-p.x)>.25 || Math.abs(n.y-p.y)>.34))??slots[diagram.nodes.length%slots.length]
  const node={id:crypto.randomUUID(),label:'Блок '+(diagram.nodes.length+1),...position}
  diagram.nodes.push(node)
  return node
}
// Refresh only the positions and connectors while the pointer is captured.
// The document receives a single change on drop.
export function positionDiagram(group:SVGGElement,diagram:DiagramBlock,width:number,moved?:Pick<DiagramNode,'id'|'x'|'y'>) {
  const centres=new Map(diagram.nodes.map(n=>{
    const p=centre(n.id===moved?.id?moved:n,width,Number(group.dataset.fieldHeight))
    p.x-=Number(group.dataset.cropX)
    p.y-=Number(group.dataset.cropY)
    return [n.id,p] as const
  }))
  for(const el of group.querySelectorAll<SVGGElement>('[data-node]')) {
    const p=centres.get(el.dataset.node!)!
    el.setAttribute('transform','translate('+p.x+' '+p.y+')')
  }
  const edges=new Map(diagram.edges.map(e=>[e.id,e]))
  for(const el of group.querySelectorAll<SVGGElement>('[data-edge]')) {
    const edge=edges.get(el.dataset.edge!)!,a=centres.get(edge.from),b=centres.get(edge.to)
    const {shaft,tip}=a&&b?connection(a,b,edge.arrow):{shaft:'',tip:''}
    el.querySelector('.edge-hit')?.setAttribute('d',shaft)
    el.querySelector('[data-shaft]')!.setAttribute('d',shaft)
    el.querySelector('[data-tip]')?.setAttribute('d',tip)
  }
}
export function diagramDrawing(diagram:DiagramBlock,hand:RenderHand,width:number):BlockDrawing {
  const centres=diagram.nodes.map(n=>centre(n,width))
  const xs=centres.map(p=>p.x),ys=centres.map(p=>p.y)
  const cropX=Math.min(...xs)-boxWidth/2-1,cropY=Math.min(...ys)-boxHeight/2-1
  const frameWidth=Math.max(...xs)+boxWidth/2+1-cropX
  const height=Math.max(...ys)+boxHeight/2+1-cropY
  const runs=diagram.nodes.map(node=>({node,run:word(node.label,hand)}))
  const missing=new Set(runs.flatMap(({run})=>[...run.absent]))
  return {width:frameWidth,height,description:'Схема: '+diagram.nodes.map(n=>n.label).join(', '),
    error:missing.size?'В подписи схемы нет начертания для '+[...missing].join(' ')+'.':undefined,
    draw(interactive=false) {
      const g=element('g',{'data-diagram':'','data-width':width,'data-field-height':diagramHeight,'data-crop-x':cropX,'data-crop-y':cropY})
      if(interactive) g.append(element('rect',{class:'diagram-area',width:frameWidth,height,rx:2,fill:'transparent',stroke:'none'}))
      for(const edge of diagram.edges) {
        const edgeGroup=element('g',{'data-edge':edge.id})
        if(interactive) edgeGroup.append(element('path',{class:'edge-hit',stroke:'transparent','stroke-width':4,fill:'none'}))
        const shaft=path('',.38);shaft.dataset.shaft='';edgeGroup.append(shaft)
        if(edge.arrow) {
          const tip=path('',.38);tip.dataset.tip='';edgeGroup.append(tip)
        }
        g.append(edgeGroup)
      }
      for(const {node,run} of runs) {
        const box=element('g',{'data-node':node.id})
        const border=path('M-15 -6.5H15Q17 -6.5 17 -4.5V4.5Q17 6.5 15 6.5H-15Q-17 6.5 -17 4.5V-4.5Q-17 -6.5 -15 -6.5Z',.38)
        if(interactive) {
          border.setAttribute('fill','transparent')
          box.append(element('rect',{class:'node-hit',x:-boxWidth/2-1,y:-boxHeight/2-1,width:boxWidth+2,height:boxHeight+2,rx:2,fill:'transparent',stroke:'none'}))
        }
        box.append(border)
        const scale=Math.min(.16,(boxWidth-5)/run.width)
        label(box,run,0,scale*10,scale,.5);g.append(box)
      }
      positionDiagram(g,diagram,width)
      return g
    }}
}
