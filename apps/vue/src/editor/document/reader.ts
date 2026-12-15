import type {PenPoint} from '../../data/model'

export interface Rect {x:number;y:number;w:number;h:number}
export interface Region extends Rect {text?:string;kind:'text'|'table'|'image';lines?:PenPoint[][]}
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
  for(const r of runs.sort((a,b)=>a.y-b.y||a.x-b.x)){
    const row=lastNear(lines,r.y,l=>Math.abs(l.y-r.y)<r.h*.32&&r.x>=l.x-1&&r.x-l.x-l.w<r.h*1.25)
    if(row){
      row.text+=((r.x-row.x-row.w)>.14*r.h?' ':'')+r.text
      Object.assign(row,bounds(row,r))
    }else lines.push({...r})
  }
  const result:Region[]=[]
  for(const line of lines){
    const p=lastNear(result,line.y,r=>line.y>=r.y+r.h*.68&&line.y-r.y-r.h<line.h*.56&&Math.abs(line.x-r.x)<line.h*.9)
    if(p){
      p.text+=(p.text?.endsWith('-')?'\n':' ')+line.text
      Object.assign(p,bounds(p,line))
    }else result.push(line)
  }
  return result
}
export async function readFile(file:File):Promise<Reader>{
  const data=new Uint8Array(await file.arrayBuffer())
  if(/\.pdf$/i.test(file.name))return (await import('./pdf')).pdf(data)
  if(/\.docx$/i.test(file.name))return (await import('./word')).word(data)
  throw Error('Выберите PDF или DOCX. Для старого DOC сохраните копию в DOCX.')
}
