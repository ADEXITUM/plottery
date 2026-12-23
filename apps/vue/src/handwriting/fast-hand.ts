import type {Hand,LetterDocument,PenPoint} from '../data/model'
import {pageGrid,size} from '../data/notebook-paper'
import {lineMetrics} from '../rendering/margins'
import {inkStrokes} from '../plotter/sheet-job'
import {motionTime,type PrintSpeed} from '../plotter/timing'
import {engine,type RenderHand} from './engine'
import {moreConnected} from './hand-time'

export type Proposal={patch:Partial<Hand>;changed:string[];name:string}
type Context={letter:string;count:number;sample:string}
const letterChar=/^[а-яёa-z]$/iu
const limit=16

// Sample actual neighbours at equally spaced ranks, so repeated pairs receive
// their natural weight without rendering every occurrence of a frequent letter.
function contexts(text:string,hand:RenderHand):Context[]{
  const chars=Array.from(text.normalize('NFC'))
  const counts=new Map<string,number>()
  for(const c of chars){
    if(!letterChar.test(c)||hand.personalForms?.[c]||!(engine.library[c]?.length>1))continue
    counts.set(c,(counts.get(c)??0)+1)
  }
  const samples=new Map<string,string[]>()
  const seen=new Map<string,number>()
  for(const [i,c] of chars.entries()){
    const n=counts.get(c)
    if(!n)continue
    const rank=seen.get(c)??0
    seen.set(c,rank+1)
    const parts=samples.get(c)??[]
    if(rank!==Math.floor((parts.length+.5)*n/Math.min(limit,n)))continue
    const neighbor=(j:number)=>letterChar.test(chars[j]??'')?chars[j]:''
    parts.push(neighbor(i-1)+c+neighbor(i+1))
    samples.set(c,parts)
  }
  return Array.from(samples,([letter,parts])=>({letter,count:counts.get(letter)!,sample:parts.join(' ')}))
    .sort((a,b)=>b.count-a.count)
}

// Symmetric nearest-point distance in glyph coordinates. Unlike comparing
// path commands, this penalizes changes of outline independently of pen order.
function outline(letter:string,index:number):PenPoint[]{
  const glyph=engine.library[letter][index]??engine.library[letter][0]
  const path=document.createElementNS('http://www.w3.org/2000/svg','path')
  path.setAttribute('d',glyph.strokes.join(' '))
  const length=path.getTotalLength()
  return Array.from({length:24},(_,i)=>{
    const p=path.getPointAtLength(i*length/23)
    return [p.x-glyph.w/2,p.y]
  })
}
function difference(a:PenPoint[],b:PenPoint[]){
  const distance=(p:PenPoint[],q:PenPoint[])=>p.reduce((sum,[x,y])=>{
    let min=Infinity
    for(const [u,v] of q)min=Math.min(min,(u-x)**2+(v-y)**2)
    return sum+Math.sqrt(min)
  },0)/p.length
  return (distance(a,b)+distance(b,a))/2
}

export const yieldToEditor=()=>new Promise<void>(resolve=>setTimeout(resolve,0))

export async function suggestHands(doc:LetterDocument,hand:RenderHand,speed:PrintSpeed,gap:number,
  signal:AbortSignal,progress:(message:string)=>void):Promise<Proposal[]>{
  signal.throwIfAborted()
  const groups=contexts(doc.text,hand)
  const regular=moreConnected(hand)
  const variants:Proposal[]=[]
  if(hand.joins!==100||regular.changed.length)variants.push({...regular,name:'Связнее'})
  if(!groups.length)return variants
  const sheet=size(doc)
  const {scale}=lineMetrics(doc,sheet.w,sheet.h,pageGrid(doc))
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const host=document.createElementNS('http://www.w3.org/2000/svg','g')
  host.setAttribute('transform','scale('+scale+')')
  svg.style.cssText='position:fixed;visibility:hidden;pointer-events:none;top:0;left:0'
  svg.append(host)
  document.body.append(svg)
  function cost(sample:string,h:RenderHand){
    const writer=engine.writer(sample,h)
    host.replaceChildren(writer.paint(writer.take(0,1e6),false))
    const lines=inkStrokes(host)
    if(!lines.length)return Infinity
    // The sample is a fragment of a line. Exclude artificial returns to park.
    return motionTime(lines,speed,1,gap,null).seconds
  }
  try{
    const selected={...hand.forms}
    const closest:{letter:string;index:number;gain:number}[]=[]
    const changed:string[]=[]
    const base={...hand,joins:100,connection:'wave' as const}
    let last=performance.now()
    for(const [i,{letter,count,sample}] of groups.entries()){
      const start=hand.forms[letter]?.[0]??engine.baseForm(hand.family,letter)
      const reference=outline(letter,start)
      const before=cost(sample,base)
      let fastest=before,near=before,quickIndex=-1,nearIndex=-1
      for(const [index,glyph] of engine.library[letter].entries()){
        if(!glyph.strokes.length)continue
        const t=cost(sample,{...base,forms:{...hand.forms,[letter]:[index]}})
        if(t<fastest-1e-6){fastest=t;quickIndex=index}
        if(t>=near)continue
        const distance=difference(reference,outline(letter,index))
        // One design unit is about 1/20 of the lowercase height. Require
        // a larger relative gain to justify a more visible substitution.
        const penalized=t+before*distance/20
        if(penalized<near){near=penalized;nearIndex=index}
      }
      if(quickIndex>=0){
        selected[letter]=[quickIndex]
        changed.push(letter)
      }
      if(nearIndex>=0)closest.push({letter,index:nearIndex,gain:(before-near)*count/Math.min(limit,count)})
      if(performance.now()-last>20){
        progress('Сравниваем буквы в словах · '+(i+1)+' из '+groups.length)
        await yieldToEditor()
        signal.throwIfAborted()
        last=performance.now()
      }
    }
    const patch={joins:100,locked:regular.patch.locked,connection:base.connection}
    const small=closest.sort((a,b)=>b.gain-a.gain).slice(0,2)
    const forms={...hand.forms}
    for(const {letter,index} of small)forms[letter]=[index]
    variants.push({name:'До двух замен',changed:small.map(x=>x.letter),patch:{...patch,forms}})
    variants.push({name:'Подбор букв',changed,patch:{...patch,forms:selected}})
    if(hand.connection!=='wave'&&changed.length){
      variants.push({name:'Свои соединения',changed,patch:{...patch,connection:hand.connection,forms:selected}})
    }
    return variants.filter((v,i)=>variants.findIndex(p=>JSON.stringify(p.patch)===JSON.stringify(v.patch))===i)
  }finally{svg.remove()}
}
