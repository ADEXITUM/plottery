import type {RenderHand} from '../handwriting/engine'
import type {MathBlock} from '../data/model'
import {element,path,word,label,invalid,type BlockDrawing} from './block-drawing'

type Point=[number,number]
export function parsePoints(source:string):Point[]|undefined {
  const points:Point[]=[]
  for(const row of source.trim().split(/\r?\n/)) {
    if(!row.trim()) continue
    const pair=row.trim().split(';').map(s=>s.trim().replace(',','.'))
    if(pair.length!==2 || pair.some(v=>!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(v))) return
    const [x,y]=pair.map(Number)
    if(!Number.isFinite(x)||!Number.isFinite(y)) return
    points.push([x,y])
  }
  return points.length>=2?points:undefined
}
function axis(points:Point[],coordinate:0|1,divisions:number) {
  let low=0,high=0
  for(const p of points) {low=Math.min(low,p[coordinate]);high=Math.max(high,p[coordinate])}
  if(low===high) {low=-1;high=1}
  const rough=(high-low)/divisions, unit=10**Math.floor(Math.log10(rough))
  const step=([1,2,5,10].find(k=>k*unit>=rough)??10)*unit
  if(!step || !Number.isFinite(step)) return
  const first=Math.floor(low/step),last=Math.ceil(high/step)
  const min=first*step,max=last*step
  if(!Number.isFinite(max-min)||!(max>min)) return
  const ticks=Array.from({length:last-first+1},(_,i)=>Number(((first+i)*step).toPrecision(8)))
  return {min,max,ticks}
}
const tickText=(v:number)=>String(v).replace('.',',')

export function mathDrawing(block:MathBlock,hand:RenderHand,available:number):BlockDrawing {
  if(block.kind==='fraction') {
    const top=block.numerator.trim(),bottom=block.denominator.trim(), description=top+' / '+bottom
    if(!top||!bottom) return invalid(description,'Заполните числитель и знаменатель.')
    const a=word(top,hand),b=word(bottom,hand),missing=[...new Set([...a.absent,...b.absent])]
    if(missing.length) return invalid(description,'В дроби нет начертания для '+missing.join(' ')+'.')
    const longest=Math.max(a.width,b.width), s=Math.min(.165,(available-5)/longest)
    const width=longest*s+3.5
    return {width,height:22,description,draw(){
      const g=element('g',{'data-math':'fraction'})
      label(g,a,width/2,7.5,s,.5)
      g.append(path('M0 11H'+width))
      label(g,b,width/2,19.5,s,.5)
      return g
    }}
  }
  const points=parsePoints(block.points)
  if(!points) return invalid('График','Для графика нужны хотя бы две точки. Каждая строка — пара x; y.')
  const ax=axis(points,0,5),ay=axis(points,1,4)
  if(!ax||!ay) return invalid('График','Значения координат выходят за доступный диапазон.')
  const right=Math.min(102,available-6),left=13,top=6,bottom=44
  const X=(v:number)=>left+(v-ax.min)/(ax.max-ax.min)*(right-left)
  const Y=(v:number)=>bottom-(v-ay.min)/(ay.max-ay.min)*(bottom-top)
  const x0=X(0),y0=Y(0)
  return {width:right+6,height:53,description:'График по точкам: '+points.map(p=>'('+p.join('; ')+')').join(', '),draw(){
    const g=element('g',{'data-math':'graph'}), lines=element('g',{fill:'none'})
    lines.append(path('M'+(left-1)+' '+y0+'H'+(right+3)),path('M'+x0+' '+(bottom+1)+'V'+(top-3)))
    lines.append(path('M'+(right+1.5)+' '+(y0-1)+'l1.5 1 -1.5 1'),path('M'+(x0-1)+' '+(top-1.5)+'l1 -1.5 1 1.5'))
    g.append(lines)
    function caption(str:string,x:number,y:number,align:number,maxWidth:number) {
      const run=word(str,hand);label(g,run,x,y,Math.min(.115,maxWidth/run.width),align)
    }
    for(const tick of ax.ticks) {
      const x=X(tick);lines.append(path('M'+x+' '+(y0-.8)+'v1.6',.23))
      if(tick!==0) caption(tickText(tick),x,y0+4.8,.5,(right-left)/ax.ticks.length)
    }
    for(const tick of ay.ticks) {
      const y=Y(tick);lines.append(path('M'+(x0-.8)+' '+y+'h1.6',.23))
      if(tick!==0) caption(tickText(tick),x0-1.8,y+1,1,10)
    }
    caption('0',x0-1.4,y0+4,1,5);caption('x',right+3,y0-1.5,.5,4);caption('y',x0+2,top-2,0,4)
    const plotted=points.map(([x,y])=>[X(x),Y(y)])
    g.append(path(plotted.map(([x,y],i)=>(i?'L':'M')+x+' '+y).join(' '),.4))
    for(const [x,y] of plotted) g.append(path('M'+(x-.55)+' '+y+'a.55 .55 0 1 0 1.1 0a.55 .55 0 1 0 -1.1 0',.27))
    return g
  }}
}
