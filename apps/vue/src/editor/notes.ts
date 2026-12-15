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
  const items:{text:string;title:boolean;parent:number;keep:boolean;score:number;index:number;listed:boolean}[]=[]
  const counts=new Map<string,number>()
  let parent=-1
  for(const line of input.split(/\r?\n/)){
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
      items.push({text,title,parent:title?-1:parent,keep,score,index,listed})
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
    return items.filter(i=>selected.has(i.index)).map(i=>{
      const text=i.text.replace(/^#{1,4}\s+/,'')
      if(i.title&&options.style!=='plain')return '# '+text
      if(options.style==='bullets'&&!i.listed)return '• '+text
      return text
    }).join('\n')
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

export async function fitNotes(plan:ReturnType<typeof planNotes>,ratio:number,limit:number,
  measure:(draft:string)=>number,signal:AbortSignal,progress:(i:number)=>void){
  const max=Math.min(plan.count,Math.max(0,Math.ceil(plan.total*ratio)-plan.required))
  let low=plan.required?0:Math.min(1,plan.count),high=Math.max(low,max),best=plan.compose(low)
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
