import type {formats} from './lecture-format'
export {lecturePrompt} from './lecture-format'
import type {SourceFragment,DiagramBlock,DiagramNode,DocumentBlock} from '../data/model'
import {parsePoints} from '../rendering/math-blocks'

export interface Lecture {text:string;sources?:SourceFragment[];blocks:DocumentBlock[]}
const id=()=>crypto.randomUUID()

// Parse only labelled boxes and directed edges. Never evaluate Mermaid, HTML or expressions.
function flowchart(rows:string[],after:number):DiagramBlock {
  const direction=/^(?:flowchart|graph)\s+(TD|TB|LR)$/i.exec(rows[0])?.[1]?.toUpperCase()
  if(!direction)throw Error('Начните схему с flowchart TD или flowchart LR.')
  const nodes=new Map<string,DiagramNode>(),edges:DiagramBlock['edges']=[]
  for(const row of rows.slice(1)){
    let previous:DiagramNode|undefined
    for(const term of row.replace(/;$/,'').split('-->')){
      const match=/^([A-Za-z]\w*)(?:\[([^\[\]<>]{1,42})\])?$/.exec(term.trim())
      if(!match)throw Error('Используйте связи A[Подпись] --> B[Подпись], по одной на строке.')
      const [,key,label]=match
      const node=nodes.get(key)??{id:id(),x:0,y:0,label:key}
      if(label)node.label=label
      nodes.set(key,node)
      if(previous)edges.push({id:id(),from:previous.id,to:node.id,arrow:true})
      previous=node
    }
  }
  return layoutDiagram([...nodes.values()],edges,direction,after)
}
export function layoutDiagram(all:DiagramNode[],edges:DiagramBlock['edges'],direction:string,after:number):DiagramBlock {
  if(!edges.length||all.length>9||edges.length>12)throw Error('Нужны связи и не более 9 узлов и 12 стрелок.')
  const placed=new Set<string>(),levels:DiagramNode[][]=[]
  while(placed.size<all.length){
    const level=all.filter(n=>!placed.has(n.id)&&edges.every(e=>e.to!==n.id||placed.has(e.from)))
    if(!level.length||level.length>3||levels.length>=3)throw Error('Разделите схему на части до трёх уровней и трёх узлов на уровне, без циклов.')
    levels.push(level)
    for(const n of level)placed.add(n.id)
  }
  levels.forEach((level,i)=>level.forEach((node,j)=>{
    const along=i/(levels.length-1),across=level.length===1?.5:j/(level.length-1)
    node.x=direction==='LR'?along:across
    node.y=direction==='LR'?across:along
  }))
  return {kind:'diagram',id:id(),after,nodes:all,edges}
}

const parsers={
  mermaid:{
    parse:flowchart
  },
  fraction:{
    parse(rows:string[],after:number):DocumentBlock{
      if(rows.length!==2||rows.some(r=>r.length>64))throw Error('Для дроби нужны две строки до 64 символов.')
      return {kind:'fraction',id:id(),after,numerator:rows[0],denominator:rows[1]}
    }
  },
  graph:{
    parse(rows:string[],after:number):DocumentBlock{
      const points=rows.join('\n')
      if(rows.length>100||!parsePoints(points))throw Error('Для графика нужны от 2 до 100 строк вида 1; 2.')
      return {kind:'graph',id:id(),after,points}
    }
  }
} satisfies Record<keyof typeof formats,unknown>
const fence='```'
export const looksFormatted=(text:string)=>/^(?:#{1,6}\s|```(?:mermaid|graph|fraction)\s*$|[-*+]\s+)|\*\*[^*\n]+\*\*/m.test(text)

export function lectureLine(row:string){
  return row.replace(/^\s{0,3}#{1,6}\s+/,'').replace(/^(\s*)[-*+]\s+/,'$1• ')
    .replace(/\*\*([^*]+)\*\*/g,'$1').replace(/`([^`]+)`/g,'$1')
}

export function parseLecture(source:string):Lecture {
  const lines=source.replace(/\r\n?/g,'\n').split('\n')
  const output:string[]=[],blocks:DocumentBlock[]=[]
  let paragraphs=0
  for(let i=0;i<lines.length;i++){
    const row=lines[i],header=row.trim()
    if(header.startsWith(fence)){
      const key=header.slice(3).trim().toLowerCase(),start=i+1
      if(!Object.hasOwn(parsers,key))throw Error('Строка '+start+'. Поддерживаются блоки '+Object.keys(parsers).join(', ')+'.')
      const body:string[]=[]
      while(++i<lines.length&&lines[i].trim()!==fence)if(lines[i].trim())body.push(lines[i].trim())
      if(i===lines.length)throw Error('Закройте блок из строки '+start+' тремя обратными кавычками.')
      if(blocks.length>=50)throw Error('Вставляйте до 50 объектов за один раз.')
      try{blocks.push(parsers[key as keyof typeof formats].parse(body,paragraphs))}
      catch(e){throw Error('Строка '+start+'. '+(e as Error).message)}
      continue
    }
    const text=lectureLine(row)
    output.push(text)
    if(text.trim())paragraphs++
  }
  return {text:output.join('\n'),blocks}
}


// Recover individual blocks only in the review dialog. Other imports stay strict.
export function reviewLecture(raw:string){
  let changes=0,asText=0
  const lines=raw.replace(/\r\n?/g,'\n').split('\n')
  if(/^```(?:md|markdown|text)?$/i.test(lines[0].trim())&&lines.at(-1)?.trim()===fence){
    lines.shift();lines.pop();changes++
  }
  const output:string[]=[]
  for(let i=0;i<lines.length;i++){
    const header=lines[i].trim()
    if(!header.startsWith(fence)){output.push(lines[i]);continue}
    const start=i
    while(++i<lines.length&&lines[i].trim()!==fence){}
    const chunk=lines.slice(start,i+1).join('\n')
    try{parseLecture(chunk);output.push(chunk);continue}catch{/* Try a smaller equivalent. */}
    const body=lines.slice(start+1,i).map(s=>s.trim()).filter(Boolean)
    changes++
    if(/^```mermaid$/i.test(header)){
      try{
        const direction=body[0]?.match(/^(?:graph|flowchart)\s+(TD|TB|LR)\s*;?$/i)?.[1]??'TD'
        const rows=body.slice(/^(graph|flowchart)\s/i.test(body[0])?1:0)
          .flatMap(row=>row.split(';')).map(row=>row.trim()).filter(Boolean)
          .map(row=>row.replace(/([A-Za-z]\w*)\s*(?:\(([^()]+)\)|\{([^{}]+)\})/g,(_,key,a,b)=>key+'['+(a||b)+']')
            .replace(/\["([^"]+)"\]/g,'[$1]').replace(/==>|→/g,'-->'))
        const labels=new Map<string,string>()
        const links:string[][]=[]
        for(const row of rows){
          const keys=row.split('-->').map(part=>{
            const match=/^([A-Za-z]\w*)\s*(?:\[([^\[\]<>]{1,42})\])?$/.exec(part.trim())
            if(!match)throw Error()
            if(match[2])labels.set(match[1],match[2])
            return match[1]
          })
          for(let j=1;j<keys.length;j++)links.push([keys[j-1],keys[j]])
        }
        if(!links.length||links.length>40||[...labels.keys()].some(k=>!links.flat().includes(k)))throw Error()
        const blocks:string[]=[]
        const build=(edges:string[])=>[fence+'mermaid','flowchart '+direction,...edges,fence].join('\n')
        let group:string[]=[]
        for(const pair of links){
          const edge=pair.map(k=>labels.has(k)?k+'['+labels.get(k)+']':k).join(' --> ')
          try{parseLecture(build([...group,edge]));group.push(edge)}
          catch{
            if(!group.length)throw Error()
            parseLecture(build([edge]))
            blocks.push(build(group));group=[edge]
          }
        }
        output.push(...blocks,build(group))
        continue
      }catch{/* Keep unsupported syntax readable, including labels on arrows. */}
    }
    asText++
    output.push(...body.filter(s=>!/^((graph|flowchart) (TD|LR|TB)|direction (LR|TB))$/i.test(s))
      .map(s=>'• '+s.replace(/(?:[A-Za-z]\w*)\["?([^\]"]+)"?\]/g,'$1').replace(/\s*-->\s*/g,' — ')))
  }
  return {text:output.join('\n'),changes,asText}
}
