import {unzipSync,strFromU8} from 'fflate'
import {canvas,type Reader,type Region,type Sheet} from './reader'

const width=794,height=1123,left=70,body=width-2*left,step=25
function parse(data:Uint8Array){
  const xml=strFromU8(data)
  if(/<!DOCTYPE/i.test(xml))throw Error('Неподдерживаемый XML.')
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  if(doc.querySelector('parsererror'))throw Error('Не удалось прочитать XML документа.')
  return doc
}
const all=(node:Element|Document,tag:string)=>Array.from(node.getElementsByTagNameNS('*',tag))
const attr=(node:Element,name:string)=>Array.from(node.attributes).find(a=>a.localName===name)?.value
function wrap(ctx:CanvasRenderingContext2D,text:string,limit:number){
  const lines:string[]=[]
  for(const row of text.split('\n')){
    let current=''
    for(const word of row.split(/\s+/)){
      const full=current?current+' '+word:word
      if(ctx.measureText(full).width<=limit){current=full;continue}
      if(current)lines.push(current)
      current=''
      for(const char of word){
        if(ctx.measureText(current+char).width>limit){lines.push(current);current=''}
        current+=char
      }
    }
    lines.push(current)
  }
  return lines
}

export async function word(data:Uint8Array):Promise<Reader>{
  let bytes=0
  const archive=unzipSync(data,{filter:entry=>{
    if(!/^word\/(document\.xml|_rels\/document\.xml\.rels|media\/[^/]+\.(png|jpe?g|webp|gif|bmp))$/i.test(entry.name))return false
    bytes+=entry.originalSize
    if(bytes>96*1024*1024)throw Error('Содержимое DOCX больше 96 МБ. Разделите документ.')
    return true
  }})
  if(!archive['word/document.xml'])throw Error('В файле нет документа Word.')
  const root=all(parse(archive['word/document.xml']),'body')[0]
  const rels=archive['word/_rels/document.xml.rels'],links=new Map<string,string>()
  if(rels)for(const r of all(parse(rels),'Relationship')){
    const target=r.getAttribute('Target')??''
    if(r.getAttribute('TargetMode')!=='External'&&/^\/?(?:word\/)?media\/[^/]+$/.test(target))
      links.set(r.getAttribute('Id')??'','word/'+target.replace(/^\/?word\//,''))
  }
  const pages:Sheet[]=[],pictures=new Map<string,ImageBitmap>()
  const measure=canvas(1,1)
  let regions:Region[]=[],commands:((ctx:CanvasRenderingContext2D)=>void)[]=[],y=left
  function finish(){
    const draw=commands
    pages.push({width,height,regions,async render(target){
      const ctx=canvas(target,target*height/width)
      ctx.scale(target/width,target/width)
      ctx.fillStyle='#21232b';ctx.strokeStyle='#758191';ctx.textBaseline='top'
      for(const paint of draw)paint(ctx)
      return ctx.canvas
    }})
    regions=[];commands=[];y=left
  }
  function room(h:number){if(y+h>height-left&&regions.length)finish()}
  function paragraph(text:string,title:boolean){
    if(!text.trim())return
    const font=title?'bold 21px Arial':'17px Arial'
    measure.font=font
    const lines=wrap(measure,text.trim(),body)
    while(lines.length){
      room(step)
      const part=lines.splice(0,Math.max(1,Math.floor((height-left-y)/step)))
      const top=y,h=part.length*step
      regions.push({kind:'text',x:left,y,w:body,h,text:part.join(' ')})
      commands.push(ctx=>{ctx.font=font;part.forEach((line,i)=>ctx.fillText(line,left,top+i*step+3))})
      y+=h+9
    }
  }
  function table(element:Element){
    let region:Region|undefined
    for(const row of Array.from(element.children).filter(r=>r.localName==='tr')){
      const cells=Array.from(row.children).filter(c=>c.localName==='tc')
        .map(c=>all(c,'p').map(p=>all(p,'t').map(t=>t.textContent).join('')).join(' '))
      if(!cells.length)continue
      measure.font='16px Arial'
      const w=body/cells.length,values=cells.map(c=>wrap(measure,c,w-14))
      const h=Math.max(...values.map(v=>v.length))*step+10
      if(h>height-left*2)throw Error('Строка таблицы длиннее страницы. Разделите её в Word.')
      room(h)
      const top=y
      if(!region||!regions.includes(region)){
        region={kind:'table',x:left,y,w:body,h:0,text:''};regions.push(region)
      }
      region.text+=(region.text?'\n':'')+cells.join(' | ')
      region.h+=h
      commands.push(ctx=>{
        ctx.font='16px Arial'
        values.forEach((lines,j)=>{
          ctx.strokeRect(left+j*w,top,w,h)
          lines.forEach((line,i)=>ctx.fillText(line,left+j*w+6,top+i*step+6))
        })
      })
      y+=h
    }
    y+=12
  }
  async function image(node:Element){
    const key=links.get(attr(node,'embed')??attr(node,'id')??'')
    if(!key||!archive[key])return
    if(!pictures.has(key))pictures.set(key,await createImageBitmap(new Blob([new Uint8Array(archive[key])])))
    const bitmap=pictures.get(key)!
    const k=Math.min(body/bitmap.width,440/bitmap.height,1),w=bitmap.width*k,h=bitmap.height*k
    room(h)
    const top=y
    regions.push({kind:'image',x:left,y,w,h})
    commands.push(ctx=>ctx.drawImage(bitmap,left,top,w,h))
    y+=h+14
  }
  const close=()=>{for(const img of pictures.values())img.close();pictures.clear()}
  try{
    for(const element of Array.from(root.children)){
      if(element.localName==='tbl'){table(element);continue}
      if(element.localName!=='p')continue
      if(all(element,'pageBreakBefore').length&&regions.length)finish()
      const style=all(element,'pStyle')[0],title=!!style&&/heading|title|заголовок/i.test(attr(style,'val')??'')
      let text=''
      for(const node of all(element,'*')){
        if(node.localName==='t')text+=node.textContent
        if(node.localName==='tab')text+=' '
        if(node.localName==='br'){
          if(attr(node,'type')==='page'){paragraph(text,title);text='';finish()}
          else text+='\n'
        }
        if(node.localName==='blip'||node.localName==='imagedata'){
          paragraph(text,title);text='';await image(node)
        }
      }
      paragraph(text,title)
    }
    if(regions.length)finish()
    if(!pages.length)throw Error('В основном тексте DOCX нет доступных абзацев или рисунков.')
    return {count:pages.length,async page(i){return pages[i]},close}
  }catch(e){close();throw e}
}
