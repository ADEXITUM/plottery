import type {Rect,Region} from './reader'

export type Word=Rect&{text:string}
export type TextRow=Word[]
export const marker=/^(?:\d{1,3}[.)]|[•●▪◦‒–—-])(?:\s|$)/u
export const markerOnly=/^(?:\d{1,3}[.)]|[•●▪◦‒–—-])$/u

// A PDF text run may contain a line, a word, or just part of a word.
// Use the actual run advance for scaling, including any leading whitespace.
export function words(ctx:CanvasRenderingContext2D,text:string,box:Rect):Word[]{
  const tokens=Array.from(text.matchAll(/\s+|\S+/gu),m=>m[0])
  const sizes=tokens.map(t=>ctx.measureText(t).width)
  const scale=box.w/(sizes.reduce((a,b)=>a+b,0)||1)
  let x=box.x
  const result:Word[]=[]
  for(const [i,t] of tokens.entries()){
    const w=sizes[i]*scale
    if(t.trim()&&w>0)result.push({text:t,x,y:box.y,w,h:box.h})
    x+=w
  }
  return result
}

export function appendRun(row:TextRow,run:TextRow,space:boolean){
  const last=row.at(-1)
  if(!space&&last&&run.length){
    const first=run[0]
    last.text+=first.text
    last.w=Math.max(last.w,first.x+first.w-last.x)
    row.push(...run.slice(1))
  }else row.push(...run)
}
export function listBreaks(text:string){
  // Some generators put multiple numbered items into a single text run.
  // Only split consecutive labels, keeping dates and decimals intact.
  return text.split('\n').map(row=>{
    const first=/^(\d{1,3})[.)]\s/.exec(row.trimStart())
    if(!first)return row
    let next=Number(first[1])+1
    return row.replace(/[ \t]+(\d{1,3})([.)])(?=\s)/g,(m,n,end)=>{
      if(Number(n)!==next)return m
      next++
      return '\n'+n+end
    })
  }).join('\n')
}
function containsWord(area:Rect,w:Word){
  const overlap=(a:number,b:number,c:number,d:number)=>Math.min(b,d)-Math.max(a,c)
  return overlap(area.y,area.y+area.h,w.y,w.y+w.h)>=.45*Math.min(w.h,area.h)&&
    overlap(area.x,area.x+area.w,w.x,w.x+w.w)>=.45*Math.min(w.w,area.w)
}
export function selectWords(regions:Region[],area:Rect){
  const rows:TextRow[]=[]
  const follows=new Map<TextRow,TextRow>()
  for(const r of regions){
    if(r.x>=area.x+area.w||r.y>=area.y+area.h||r.x+r.w<=area.x||r.y+r.h<=area.y)continue
    let previous:TextRow|undefined
    for(const [i,line] of (r.rows??[]).entries()){
      const inside=line.filter(w=>containsWord(area,w))
      if(inside.length)rows.push(inside)
      const full=inside.length===line.length&&inside.length>0
      if(full&&previous&&r.continuations?.has(i))follows.set(inside,previous)
      previous=full?inside:undefined
    }
  }
  rows.sort((a,b)=>Math.abs(a[0].y-b[0].y)<Math.min(a[0].h,b[0].h)*.35?a[0].x-b[0].x:a[0].y-b[0].y)
  const lines:string[]=[]
  for(const [i,row] of rows.entries()){
    const text=row.map(w=>w.text).join(' ')
    if(i&&Math.abs(rows[i-1][0].y-row[0].y)<.35*row[0].h)lines[lines.length-1]+=' | '+text
    else if(i&&follows.get(row)===rows[i-1])lines[lines.length-1]+=' '+text
    else lines.push(text)
  }
  return {words:rows.flat(),text:listBreaks(lines.join('\n'))}
}
