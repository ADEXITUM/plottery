import type {ParagraphStyle} from '../data/model'

export interface Options {
  keepLists:boolean;definitions:boolean;terms:string;style:'structured'|'bullets'|'plain'
}
const list=/^(?:[-–—•*]|\d+(?:\.\d+)*[.)])\s+/
const definition=/^[^.!?]{1,70}\s[—–-]\s|(?:\b|^|\s)(?:это|называют(?:ся)?|называется|представляет собой|определяется как|означает|состоит из|подразделяют(?:ся)?|включает в себя)(?=\s|[,:])/iu
const termsOf=(s:string)=>s.toLowerCase().match(/[\p{L}]{4,}/gu)??[]
const segmented=new Intl.Segmenter('ru',{granularity:'sentence'})
const heading=(s:string)=>s.length<90&&(/^(?:#{1,4}\s|(?:глава|лекция|тема|раздел)\s+\d)/iu.test(s)||s.endsWith(':')||(/^\p{Lu}/u.test(s)&&!/[.!?;]$/.test(s)&&s.split(/\s/).length<=8))

// Rank complete sentences, link each to its preceding heading, then restore reading order.
export function planNotes(input:string,options:Options){
  const wanted=options.terms.split(/[,;\n]/).map(x=>x.trim().toLowerCase()).filter(Boolean)
  const items:{text:string;title:boolean;parent:number;keep:boolean;score:number;index:number;listed:boolean;line:number}[]=[]
  const counts=new Map<string,number>()
  let parent=-1
  for(const [lineIndex,line] of input.split(/\r?\n/).entries()){
    const raw=line.trim()
    if(!raw)continue
    const listed=list.test(raw),title=!listed&&heading(raw)
    const parts=listed||title?[raw]:Array.from(segmented.segment(raw),s=>s.segment.trim())
    for(const [pos,text] of parts.entries()){
      const index=items.length
      const keep=(listed&&options.keepLists)||(options.definitions&&definition.test(text))||
        wanted.some(t=>text.toLowerCase().includes(t))
      const score=(title?0:pos===0?1.25:0)+(definition.test(text)?2:0)+(/\d/.test(text)?.7:0)+
        (/(^|\s)(не|без|кроме|важно|вывод|таким образом)\s/i.test(text)?1:0)
      items.push({text,title,parent:title?-1:parent,keep,score,index,listed,line:lineIndex})
      if(title)parent=index
      for(const w of new Set(termsOf(text)))counts.set(w,(counts.get(w)??0)+1)
    }
  }
  const required=new Set<number>()
  for(const i of items){
    if(i.keep){required.add(i.index);if(i.parent>=0)required.add(i.parent)}
    const words=termsOf(i.text)
    i.score+=words.reduce((a,w)=>a+Math.log(1+(counts.get(w)??0)),0)/Math.max(words.length,1)
  }
  // Spread the first pass across the source even when it has no headings.
  const groups=Math.min(16,Math.max(1,Math.ceil(items.length/14)))
  // A heading with a body enters the draft together with a sentence from that body.
  const parents=new Set(items.map(i=>i.parent))
  const byScore=items.filter(i=>!required.has(i.index)&&!parents.has(i.index)).sort((a,b)=>b.score-a.score)
  const ranks=new Map<number,number>()
  for(const item of byScore){
    const group=Math.floor(groups*item.index/items.length)
    const rank=ranks.get(group)??0
    item.score-=rank*.45
    ranks.set(group,rank+1)
  }
  const sorted=byScore.sort((a,b)=>b.score-a.score||a.index-b.index)
  function compose(take:number){
    const selected=new Set(required)
    for(const item of sorted.slice(0,take)){
      selected.add(item.index)
      if(item.parent>=0)selected.add(item.parent)
    }
    const paragraphs:string[]=[]
    let lastLine=-1,lastIndex=-1
    for(const i of items){
      if(!selected.has(i.index))continue
      const text=i.text.replace(/^#{1,4}\s+/,'')
      if(i.title&&options.style!=='plain')paragraphs.push('# '+text)
      else if(options.style==='bullets'&&!i.listed)paragraphs.push('• '+text)
      else if(lastLine===i.line&&lastIndex+1===i.index)paragraphs[paragraphs.length-1]+=' '+text
      else paragraphs.push(text)
      lastLine=i.line;lastIndex=i.index
    }
    return paragraphs.join('\n')
  }
  return {compose,count:sorted.length,required:required.size,total:items.length}
}
export function parseNotes(draft:string){
  const paragraphStyles:ParagraphStyle[]=[]
  const text=draft.trim().split('\n').map(line=>{
    const heading=/^#\s+/.test(line)
    paragraphStyles.push(heading?{heading:true,accent:true}:list.test(line)?{indent:1}:{})
    return line.replace(/^#\s+/,'')
  }).join('\n')
  return {text,paragraphStyles}
}

// Keep at least one selection per file even when the page target is too small.
export function planSections(texts:string[],options:Options){
  const plans=texts.map(text=>planNotes(text,options))
  const count=plans.reduce((sum,p)=>sum+p.count,0)
  function compose(take:number){
    let remaining=take,available=count
    return plans.map(plan=>{
      const share=available?Math.round(remaining*plan.count/available):0
      remaining-=share
      available-=plan.count
      return plan.compose(Math.max(plan.required?0:1,share))
    })
  }
  return {compose,count,required:plans.some(p=>p.required)?1:0}
}

export function joinSections(parts:string[],full:boolean){
  if(full&&parts.length===1)return {text:parts[0].trim(),paragraphStyles:undefined}
  const paragraphStyles:ParagraphStyle[]=[]
  const text=parts.map(part=>{
    const section=full?{text:part.trim(),paragraphStyles:part.trim().split('\n').map(():ParagraphStyle=>({}))}:parseNotes(part)
    if(parts.length>1)section.paragraphStyles[0].pageBreakBefore=true
    for(const style of section.paragraphStyles)paragraphStyles.push(style)
    return section.text
  }).join('\n')
  return {text,paragraphStyles}
}

export async function fitNotes<T>(plan:{count:number;required:number;compose:(take:number)=>T},limit:number,
  measure:(draft:T)=>number,signal:AbortSignal,progress:(i:number)=>void){
  let low=plan.required?0:Math.min(1,plan.count),high=plan.count,best=plan.compose(low)
  // The first probe is bounded by the target size, so a book needn't be laid out in full.
  let n=Math.min(high,Math.max(low,limit*22)),i=0
  while(low<=high){
    signal.throwIfAborted()
    progress(++i)
    await new Promise(resolve=>setTimeout(resolve,0))
    signal.throwIfAborted()
    const draft=plan.compose(n),count=measure(draft)
    if(count<=limit){
      best=draft;low=n+1
      if(n===high)break
      n=count<limit-1?Math.min(high,Math.max(low,Math.ceil(n*limit/Math.max(1,count)))):Math.min(high,Math.max(low,n+Math.ceil(n/3)))
    }else{
      high=n-1
      n=Math.floor((low+high)/2)
    }
  }
  return best
}
