import {appendRun,listBreaks,marker,markerOnly,type TextRow} from './selection'
import type {PenPoint} from '../../data/model'

export interface Rect {x:number;y:number;w:number;h:number}
export interface Region extends Rect {text?:string;rows?:TextRow[];continuations?:Set<number>;kind:'text'|'table'|'image';lines?:PenPoint[][]}
export interface Sheet {
  width:number;height:number
  regions:Region[]
  render:(width:number)=>Promise<HTMLCanvasElement>
}
export interface Reader {count:number;page:(index:number)=>Promise<Sheet>;close:()=>void}

export function canvas(width:number,height:number){
  const el=document.createElement('canvas')
  el.width=Math.max(1,Math.ceil(width));el.height=Math.max(1,Math.ceil(height))
  const ctx=el.getContext('2d')!
  ctx.fillStyle='#fff';ctx.fillRect(0,0,el.width,el.height)
  return ctx
}
export function bounds(a:Rect,b:Rect):Rect {
  const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y)
  return {x,y,w:Math.max(a.x+a.w,b.x+b.w)-x,h:Math.max(a.y+a.h,b.y+b.h)-y}
}
// Search backwards only through recent lines. Runs are ordered by vertical
// position, so scanning the entire page for every word is unnecessary.
function lastNear(lines:Region[],y:number,test:(line:Region)=>boolean){
  for(let i=lines.length-1;i>=0;i--){
    if(test(lines[i]))return lines[i]
    if(lines[i].y+lines[i].h<y-120&&i<lines.length-24)break
  }
}
export function paragraphs(runs:Region[]):Region[]{
  const lines:Region[]=[]
  // Sort by baseline bands before stitching runs. Numbers, bullets and
  // neighbouring spans may have slightly different baselines or fonts.
  for(const r of runs.sort((a,b)=>Math.abs(a.y-b.y)<Math.min(a.h,b.h)*.3?a.x-b.x:a.y-b.y)){
    const row=lastNear(lines,r.y,l=>Math.abs(l.y-r.y)<r.h*.32&&r.x>=l.x-1&&r.x-l.x-l.w<r.h*(markerOnly.test(l.text!)?4:2.5))
    if(row){
      const space=r.x-row.x-row.w>.11*r.h||markerOnly.test(row.text!)
      row.text+=(space?' ':'')+r.text
      if(row.rows&&r.rows)appendRun(row.rows[0],r.rows[0],space)
      Object.assign(row,bounds(row,r))
    }else lines.push({...r})
  }
  const result:Region[]=[]
  for(const line of lines){
    const p=lastNear(result,line.y,r=>{
      const dx=line.x-r.x
      const previous=r.rows?.at(-1)?.[0]
      const gap=line.y-r.y-r.h
      if(gap<-.3*line.h||gap>=.85*line.h||previous&&Math.abs(previous.h-line.h)>.25*line.h)return false
      // A first-line indent shifts back to the margin. A hanging indent
      // shifts forward under the item text. Require horizontal overlap.
      const overlap=Math.min(r.x+r.w,line.x+line.w)-Math.max(r.x,line.x)
      return overlap>0&&(Math.abs(dx)<line.h*.9||
        (dx<0&&r.rows?.length===1&&-dx<=line.h*4)||
        (dx>0&&dx<=line.h*5&&marker.test(r.text!))||
        (previous!==undefined&&Math.abs(previous.x-line.x)<line.h*.5))
    })
    if(p){
      const separate=marker.test(line.text!)||/[:：]$/.test(p.text!)
      if(!separate&&p.rows)(p.continuations??=new Set()).add(p.rows.length)
      p.text+=(separate?'\n':' ')+line.text
      if(line.rows)p.rows?.push(...line.rows)
      Object.assign(p,bounds(p,line))
    }else result.push(line)
  }
  for(const block of result)block.text=listBreaks(block.text!)
  return result
}
export async function readFile(name:string,bytes:ArrayBuffer):Promise<Reader>{
  const data=new Uint8Array(bytes)
  if(/\.pdf$/i.test(name))return (await import('./pdf')).pdf(data)
  if(/\.docx$/i.test(name))return (await import('./word')).word(data)
  throw Error('Выберите PDF или DOCX. Для старого DOC сохраните копию в DOCX.')
}
