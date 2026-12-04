import type { BedProfile, LetterDocument, Mode, Theme } from '../data/model'
import type {DocumentPages} from './document-layout'
import { asBlob,makePage,scanned,size } from './pages'
import {cornerSvg} from '../plotter/bed-export'
import {centered,standardClamp} from '../plotter/bed'
import {desktop} from '../plotter/desktop'

export async function saveBlob(blob:Blob,name:string) {
  if(desktop) {
    const encoded=await new Promise<string>((resolve,reject)=>{
      const reader=new FileReader()
      reader.onload=()=>resolve(String(reader.result).split(',')[1])
      reader.onerror=()=>reject(reader.error)
      reader.readAsDataURL(blob)
    })
    return desktop.SaveFile(name,encoded)
  }
  const link=document.createElement('a')
  const url=URL.createObjectURL(blob)
  link.href=url; link.download=name; link.click()
  setTimeout(()=>URL.revokeObjectURL(url),15_000)
  return true
}
export function basename(doc:LetterDocument) {
  return doc.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'').trim() || 'Plottery'
}
export function png(canvas:HTMLCanvasElement) {
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(data=>data?resolve(data):reject(Error('PNG')),'image/png'))
}
export function vectorPage(pages:DocumentPages,index:number,doc:LetterDocument,mode:Mode,theme:Theme,profile:BedProfile=standardClamp) {
  if(mode!=='plot') return makePage(pages,index,doc,mode,theme)
  const sheet=size(doc)
  return cornerSvg(pages,index,sheet,doc.bedPlacement??centered(sheet),profile)
}
export async function exportBook(pages:DocumentPages,doc:LetterDocument,mode:Mode,theme:Theme,progress:(n:number)=>void,profile?:BedProfile) {
  const name=basename(doc)
  if(mode==='scan') {
    const {jsPDF}=await import('jspdf'), {w,h}=size(pages.paper(0))
    const pdf=new jsPDF({orientation:doc.orientation==='portrait'?'portrait':'landscape',unit:'mm',format:[w,h],compress:true})
    for(let i=0;i<pages.count;i++) {
      progress(i+1)
      const paper=pages.paper(i),{w,h}=size(paper)
      const canvas=await scanned(pages,i,paper,theme)
      if(i) pdf.addPage([w,h],doc.orientation==='portrait'?'portrait':'landscape')
      pdf.addImage(canvas.toDataURL('image/jpeg',.9),'JPEG',0,0,w,h)
      canvas.width=0
      await new Promise(resolve=>setTimeout(resolve,0))
    }
    await saveBlob(pdf.output('blob'),name+'.pdf')
  } else {
    const {zipSync,strToU8}=await import('fflate'), files:Record<string,Uint8Array>={}
    for(let i=0;i<pages.count;i++) {
      progress(i+1)
      files['page-'+String(i+1).padStart(3,'0')+'.svg']=strToU8(await asBlob(vectorPage(pages,i,pages.paper(i),mode,theme,profile)).text())
      await new Promise(resolve=>setTimeout(resolve,0))
    }
    await saveBlob(new Blob([new Uint8Array(zipSync(files))],{type:'application/zip'}),name+'.zip')
  }
}
