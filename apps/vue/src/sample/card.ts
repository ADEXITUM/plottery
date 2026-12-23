import type {LetterDocument,PenPoint,Records} from '../data/model'
import {savedRenderHand} from '../handwriting/engine'
import {defaultBed,inkBounds,onBed,paperTopReach,placementProblem,sheetTransform,upperRightPark} from '../plotter/bed'
import {sheetJob} from '../plotter/sheet-job'
import {defaultPrintSpeed,estimateSeconds} from '../plotter/timing'
import {element} from '../rendering/block-drawing'
import {size,typeset} from '../rendering/pages'
import {sampleHandwriting} from './draft'

export const sampleVersion=1
export const sampleText='Съешь ещё этих мягких\nфранцузских булок,\nда выпей чаю.\nPaper and ink\n0123456789'

export interface SampleCard {preview:SVGSVGElement; job:string; strokes:number; points:PenPoint[][]; pages:ReturnType<typeof sampleLayout>}
export class SampleOverflow extends Error {
  constructor(){super('Образец не помещается на один лист. Уменьшите размер букв, их ширину или интервалы.')}
}

// Only the hand comes from the workshop. Recreate even nested page data each time.
export function sampleLayout(handwriting:Records['handwriting']){
  const doc:LetterDocument={
    title:'Образец Plottery',text:sampleText,blocks:[],format:'a5',orientation:'landscape',
    margins:{left:18,right:18,top:30,bottom:30},ruling:'ruled',ink:'blue',strength:52,scanSeed:17,
    alignments:sampleText.split('\n').map(()=>'center'),handwritingPercent:150,
  }
  const pages=typeset(doc,savedRenderHand(sampleHandwriting(handwriting)),defaultBed)
  if(pages.absent.length)throw Error('Нет начертания для «'+pages.absent[0]+'». Перезагрузите страницу, чтобы обновить библиотеку.')
  if(pages.issues.length)throw Error(pages.issues[0])
  if(pages.count!==1)throw new SampleOverflow()
  if(pages.text(0)!==sampleText)throw Error('Не удалось разместить весь текст образца. Перезагрузите страницу.')
  return pages
}

// The pen gives each non-space character one hit area. Deferred accents and
// connecting paths can change the number of pen lifts independently of this.
function checkLetters(ink:SVGGElement){
  const letters=ink.querySelectorAll<SVGGElement>('.letter-hit')
  const expected=Array.from(sampleText.replace(/\s/g,''))
  if(letters.length!==expected.length)throw Error('В образце пропущены знаки. Перезагрузите страницу.')
  for(const [i,letter] of letters.entries()){
    if(letter.dataset.letter!==expected[i]||![...letter.querySelectorAll('path')].some(path=>path.getTotalLength()>0))
      throw Error('Нет штрихов для «'+expected[i]+'». Выберите другое начертание или запишите знак заново.')
  }
}

export function makeSample(handwriting:Records['handwriting']):SampleCard{
  const pages=sampleLayout(handwriting),paper=pages.paper(0),sheet=size(paper)
  const placement=paper.bedPlacement
  if(!placement||paper.placementIssue)throw Error(paper.placementIssue||'Не удалось разместить образец на столе.')
  const preview=element('svg',{viewBox:'0 0 '+sheet.w+' '+sheet.h,width:sheet.w,height:sheet.h,
    role:'img','aria-label':sampleText,'data-sample-version':sampleVersion})
  const desc=element('desc')
  desc.textContent=sampleText
  preview.append(desc,element('rect',{width:sheet.w,height:sheet.h,fill:'#fff'}))
  for(const {y} of pages.pageLines(0))
    preview.append(element('line',{x1:12,y1:y,x2:sheet.w-12,y2:y,stroke:'#d5e1ed','stroke-width':.35}))

  // Measure precisely the preview ink, temporarily transformed into grid mm.
  // Ruling and background stay outside sheetJob.
  const ink=pages.flow(0,true)
  ink.setAttribute('data-ink','')
  ink.setAttribute('stroke','#24569a')
  ink.setAttribute('transform',sheetTransform(sheet,placement))
  preview.append(ink)
  preview.style.cssText='position:fixed;left:0;top:0;visibility:hidden;pointer-events:none'
  document.body.append(preview)
  try{
    checkLetters(ink)
    const issue=placementProblem(inkBounds(ink),sheet,placement,defaultBed,paper)
    if(issue)throw new SampleOverflow()
    const rect=onBed({x:0,y:0,...sheet},sheet,placement)
    const job=sheetJob(ink,defaultBed,rect,undefined,upperRightPark,paperTopReach(paper.format))
    if(estimateSeconds(job.strokes,defaultPrintSpeed)>600)
      throw Error('Расчётное время образца больше 10 минут. Упростите штрихи личных букв в мастерской.')
    const page={number:1,total:1,single:true}
    return {preview,pages,points:job.strokes,job:JSON.stringify({...job,page}),strokes:job.strokes.length}
  }finally{
    preview.remove()
    preview.removeAttribute('style')
    ink.removeAttribute('transform')
  }
}
