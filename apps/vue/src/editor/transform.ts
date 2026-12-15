import type {DiagramBlock} from '../data/model'
import type {Lecture} from './lecture'
import type {instructions} from './transform-prompt.mjs'

export type Format=keyof typeof instructions
export const formats:Record<Format,string>={tree:'Иерархия',flow:'Блок-схема',compare:'Таблица',outline:'Список',brief:'Конспект'}
interface Entry {label:string;depth:number;parent:number}
const id=()=>crypto.randomUUID()

export function addedNumbers(source:string,result:string){
  const numbers=(text:string)=>text.replace(/^\s*\d+[.)]\s+/gm,'').match(/\d+(?:[.,]\d+)?/g)??[]
  const known=new Set(numbers(source))
  return [...new Set(numbers(result).filter(n=>!known.has(n)))]
}

// Preserve source order. Markers carry structure, not part of the caption.
// Indentation can be tabs or any consistent positive number of spaces.
export function entries(text:string):Entry[]{
  const lines=text.replace(/\t/g,'  ').split(/\r?\n/).filter(s=>s.trim())
  // A decimal value such as "12.5 мг" is only outline numbering under a numbered heading.
  const marked=/^(?:[-*•–—▪]|\d+[.)])\s+/
  const firstTitle=lines.length>1&&!marked.test(lines[0].trim())&&marked.test(lines[1].trim())&&
    (lines[0].trim().endsWith(':')||lines[1].search(/\S/)===lines[0].search(/\S/))
  const levels:number[]=[],stack:number[]=[]
  let heading:string|undefined
  return lines.map((line,i)=>{
    const n=line.search(/\S/),raw=line.trim()
    const counter=/^(\d+)[.)]\s/.exec(raw)
    if(counter)heading=counter[1]
    const section=/^(\d+(?:\.\d+)+)[.)]?\s+/.exec(raw)
    const number=section?.[1].split('.')[0]===heading?section?.[1]:undefined
    const indent=firstTitle&&!i?-1:n
    while(levels.length&&levels.at(-1)!>indent)levels.pop()
    if(levels.at(-1)!==indent)levels.push(indent)
    const depth=Math.max(levels.length-1,(number?.split('.').length??1)-1+Number(firstTitle&&i>0))
    const label=number&&section?raw.slice(section[0].length):raw.replace(marked,'').trim()
    const parent=depth?stack[depth-1]:-1
    stack.length=depth;stack.push(i)
    return {label,depth,parent}
  })
}

export function localTransform(text:string,format:Format){
  const trimmed=text.replace(/^(?:[ \t]*\r?\n)+/,'').trimEnd()
  const rows=trimmed.split(/\r?\n/).filter(x=>x.trim())
  if(format==='compare'){
    return rows.map(row=>row.split(/\s*(?:\||\t|;|\s[—–]\s|:\s)\s*/).map(x=>x.trim()).join(' | ')).join('\n')
  }
  if(format==='brief'){
    // A transparent extractive fallback: keep the leading sentence of each paragraph.
    return rows.map(line=>line.trim().split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z])/u)[0]).join('\n')
  }
  if(format==='flow')return entries(trimmed.replace(/\s*(?:→|->)\s*/g,'\n')).map(e=>e.label).join('\n')
  if(format==='outline'&&rows.length===1)return trimmed.split(/(?<=[.!?;])\s+/).map(t=>'- '+t).join('\n')
  return entries(trimmed).map(e=>'  '.repeat(e.depth)+(format==='outline'?'- ':'')+e.label).join('\n')
}

function diagram(text:string,tree:boolean):DiagramBlock{
  const data=entries(text)
  if(data.length<2)throw Error('Введите подписи хотя бы двух узлов, каждую на своей строке.')
  if(data.length>9)throw Error('На одной схеме помещается до 9 узлов. Разделите список.')
  if(data.some(e=>!e.label||e.label.length>42))throw Error('Для схемы нужны подписи от 1 до 42 символов. Сократите их в результате.')
  if(tree&&data.some(e=>e.parent===undefined||e.depth>2))throw Error('Используйте до трёх уровней и проверьте отступы.')
  const nodes=data.map(r=>({id:id(),label:r.label,x:0,y:0}))
  const edges:DiagramBlock['edges']=[]
  const maxDepth=Math.max(...data.map(e=>e.depth))
  if(tree&&!maxDepth)throw Error('Сдвиньте дочерние строки вправо пробелами или выберите блок-схему.')
  const cols=Math.min(3,data.length)
  const rows=Math.ceil(data.length/cols)
  nodes.forEach((node,i)=>{
    const {depth,parent}=data[i]
    if(tree){
      const peers=data.filter(e=>e.depth===depth)
      if(peers.length>3)throw Error('Поместите не больше трёх узлов на одном уровне.')
      node.y=depth/maxDepth
      const index=peers.indexOf(data[i])
      node.x=peers.length===1?.5:index/(peers.length-1)
      if(depth&&peers.every(p=>p.parent===parent)){
        const span=(peers.length-1)/2
        const left=Math.max(0,Math.min(1-span,nodes[parent].x-span/2))
        node.x=left+index/2
      }
    }else{
      const row=Math.floor(i/cols),col=i%cols
      node.x=(row%2?cols-1-col:col)/(cols-1)
      node.y=rows===1?.5:row/(rows-1)
    }
    const from=tree?parent:i-1
    if(from>=0)edges.push({id:id(),from:nodes[from].id,to:node.id,arrow:true})
  })
  return {id:id(),kind:'diagram',nodes,edges,after:0}
}
export function comparison(text:string){
  return text.split('\n').filter(t=>t.trim()).map(t=>t.trim().replace(/^\||\|$/g,'').split('|').map(x=>x.trim()))
    .filter(cells=>!cells.every(x=>/^:?-{2,}:?$/.test(x)))
}
export function transformResult(text:string,format:Format):Lecture{
  if(!text.trim())throw Error('Заполните результат.')
  if(format==='tree'||format==='flow')return {text:'',blocks:[diagram(text,format==='tree')]}
  if(format==='compare'){
    const rows=comparison(text)
    if(rows.length<2||rows[0].length<2||rows.some(r=>r.length!==rows[0].length))throw Error('Нужно хотя бы две строки с одинаковым числом столбцов. Разделите ячейки знаком |.')
    if(rows.length>14||rows[0].length>6||rows.flat().some(c=>c.length>120))throw Error('До 14 строк, 6 столбцов и 120 символов в ячейке.')
    return {text:'',blocks:[{kind:'table',id:id(),cells:rows,after:0}]}
  }
  return {text:text.trim(),blocks:[]}
}
