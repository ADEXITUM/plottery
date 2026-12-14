import type {DiagramBlock,DiagramNode,DocumentBlock} from '../data/model'
import {parsePoints} from '../rendering/math-blocks'

export interface Lecture {text:string;blocks:DocumentBlock[]}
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
  const all=[...nodes.values()]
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

const formats={
  mermaid:{
    example:'flowchart TD\nA[Сердце] --> B[Артерии]\nB --> C[Капилляры]',
    rule:'Схема без циклов. Только flowchart TD или LR, идентификаторы латиницей, короткие подписи в квадратных скобках, до 3 уровней по 3 узла. Каждая связь на своей строке.',
    parse:flowchart
  },
  fraction:{
    example:'a + b\n2',
    rule:'Дробь. Две строки, сначала числитель, затем знаменатель. До 64 символов в каждой строке.',
    parse(rows:string[],after:number):DocumentBlock{
      if(rows.length!==2||rows.some(r=>r.length>64))throw Error('Для дроби нужны две строки до 64 символов.')
      return {kind:'fraction',id:id(),after,numerator:rows[0],denominator:rows[1]}
    }
  },
  graph:{
    example:'0; 0\n1; 2\n2; 3',
    rule:'График по заданным числам. От 2 до 100 точек, на каждой строке x; y. Не придумывай данные.',
    parse(rows:string[],after:number):DocumentBlock{
      const points=rows.join('\n')
      if(rows.length>100||!parsePoints(points))throw Error('Для графика нужны от 2 до 100 строк вида 1; 2.')
      return {kind:'graph',id:id(),after,points}
    }
  }
}
const fence='```'
export function lecturePrompt(){
  return [
    'Оформи лекцию для рукописной студии Plottery. Используй русский текст, короткие абзацы, заголовки # и списки с дефисом. Без эмодзи, HTML, таблиц, LaTeX и внешней рамки кода.',
    'Когда полезно, поставь после отдельного абзаца редактируемую вставку в блоке кода. Внутри используй только указанный синтаксис. Примеры формата:',
    ...Object.entries(formats).map(([key,f])=>[f.rule,fence+key,f.example,fence].join('\n')),
    'Тема или исходный текст лекции:'
  ].join('\n\n')
}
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
      if(!Object.hasOwn(formats,key))throw Error('Строка '+start+'. Поддерживаются блоки '+Object.keys(formats).join(', ')+'.')
      const body:string[]=[]
      while(++i<lines.length&&lines[i].trim()!==fence)if(lines[i].trim())body.push(lines[i].trim())
      if(i===lines.length)throw Error('Закройте блок из строки '+start+' тремя обратными кавычками.')
      if(blocks.length>=50)throw Error('Вставляйте до 50 объектов за один раз.')
      try{blocks.push(formats[key as keyof typeof formats].parse(body,paragraphs))}
      catch(e){throw Error('Строка '+start+'. '+(e as Error).message)}
      continue
    }
    const text=lectureLine(row)
    output.push(text)
    if(text.trim())paragraphs++
  }
  return {text:output.join('\n'),blocks}
}
