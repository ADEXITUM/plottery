import {getDocument,GlobalWorkerOptions,OPS,Util,type PDFPageProxy} from 'pdfjs-dist'
import {words} from './selection'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {canvas,paragraphs,type Reader,type Region,type Sheet} from './reader'
import type {PenPoint} from '../../data/model'

GlobalWorkerOptions.workerSrc=worker

// Preserve simple stroked paths in page coordinates. Fills, masks and curves
// remain on the rendered page and can be captured together with a frame.
async function illustrations(page:PDFPageProxy,transform:number[]){
  const {fnArray,argsArray}=await page.getOperatorList()
  const regions:Region[]=[],stack:number[][]=[],paths:PenPoint[][]=[]
  let matrix=transform
  const point=(x:number,y:number):PenPoint=>[x*matrix[0]+y*matrix[2]+matrix[4],x*matrix[1]+y*matrix[3]+matrix[5]]
  for(let i=0;i<fnArray.length;i++){
    const op=fnArray[i],args=argsArray[i]
    if(op===OPS.save||op===OPS.paintFormXObjectBegin){
      stack.push(matrix)
      if(op===OPS.paintFormXObjectBegin&&args[0])matrix=Util.transform(matrix,args[0])
    }else if(op===OPS.restore||op===OPS.paintFormXObjectEnd)matrix=stack.pop()??transform
    else if(op===OPS.transform)matrix=Util.transform(matrix,args)
    else if(op===OPS.paintImageXObject||op===OPS.paintInlineImageXObject){
      const bounds=new Float32Array([Infinity,Infinity,-Infinity,-Infinity])
      Util.axialAlignedBoundingBox([0,0,1,1],matrix,bounds)
      const [x,y,x2,y2]=bounds
      if(x2-x>10&&y2-y>10)regions.push({kind:'image',x,y,w:x2-x,h:y2-y})
    }else if(op===OPS.constructPath&&args[0]===OPS.stroke&&paths.length<1200){
      const data=args[1]?.[0]
      if(!(data instanceof Float32Array)||data.length>12000)continue
      const lines:PenPoint[][]=[]
      let ok=true
      for(let j=0;j<data.length;){
        const code=data[j++],line=lines.at(-1)
        if(code===0)lines.push([point(data[j++],data[j++])])
        else if(code===1&&line)line.push(point(data[j++],data[j++]))
        else if(code===4&&line)line.push(line[0])
        else{ok=false;break}
      }
      if(ok)paths.push(...lines.filter(l=>l.length>1))
    }
  }
  // Group adjacent segments. Each group is selectable as a single object.
  const groups:Region[]=[]
  for(const line of paths){
    const xs=line.map(p=>p[0]),ys=line.map(p=>p[1])
    let x=Math.min(...xs),y=Math.min(...ys),right=Math.max(...xs),bottom=Math.max(...ys)
    const lines=[line]
    for(let i=groups.length-1;i>=0;i--){
      const g=groups[i]
      if(g.x>right+4||g.y>bottom+4||g.x+g.w<x-4||g.y+g.h<y-4)continue
      x=Math.min(x,g.x);y=Math.min(y,g.y);right=Math.max(right,g.x+g.w);bottom=Math.max(bottom,g.y+g.h)
      lines.push(...g.lines!);groups.splice(i,1)
    }
    groups.push({kind:'image',x,y,w:right-x,h:bottom-y,lines})
  }
  return regions.concat(groups.filter(g=>g.w>10&&g.h>10))
}

async function sheet(page:PDFPageProxy):Promise<Sheet>{
  const view=page.getViewport({scale:1}),{width,height,transform}=view
  const runs:Region[]=[]
  const {items,styles}=await page.getTextContent()
  const measure=canvas(1,1)
  for(const item of items){
    if(!('str' in item)||!item.str.trim())continue
    const [, ,a,b,x,y]=Util.transform(transform,item.transform)
    const h=Math.max(1,Math.hypot(a,b))
    const box={x,y:y-h*.85,w:Math.max(1,item.width*view.scale),h}
    measure.font=h+'px '+(styles[item.fontName]?.fontFamily||'serif')
    const row=words(measure,item.str,box)
    if(!row.length)continue
    const first=row[0],last=row.at(-1)!
    runs.push({...box,x:first.x,w:last.x+last.w-first.x,text:row.map(word=>word.text).join(' '),kind:'text',rows:[row]})
  }
  const text=paragraphs(runs)
  const images=await illustrations(page,transform)
  return {width,height,regions:[...images,...text],async render(target){
    const viewport=page.getViewport({scale:Math.min(target/width,3500/height)})
    const ctx=canvas(viewport.width,viewport.height)
    await page.render({canvas:ctx.canvas,viewport}).promise
    return ctx.canvas
  }}
}

export async function pdf(data:Uint8Array):Promise<Reader>{
  const task=getDocument({data,useSystemFonts:true,useWasm:false})
  task.onPassword=(update:(reason:Error)=>void)=>update(new Error('Документ защищён паролем'))
  try{
    const file=await task.promise
    const pages=new Map<number,Promise<Sheet>>()
    return {count:file.numPages,page(i){
      if(!pages.has(i))pages.set(i,file.getPage(i+1).then(sheet))
      return pages.get(i)!
    },close(){void task.destroy()}}
  }catch{
    void task.destroy()
    throw Error('Не удалось открыть PDF. Проверьте файл или сохраните копию без пароля.')
  }
}
