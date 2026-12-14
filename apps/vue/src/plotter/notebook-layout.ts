import type {BedProfile,LetterDocument} from '../data/model'
import {frameInsets,notebookGrid,lastCell,notebookSide,pageGrid,printOffset,redMargin,notebookSize,rulingStep,size} from '../data/notebook-paper'
import {a4BodyPlacement,bed,centered,fitMargins,freeArea,paperTopReach,spreadPage} from './bed'
import {paperMargins} from '../rendering/margins'

type Spread=NonNullable<LetterDocument['spread']>
export type PagePaper=LetterDocument & {placementIssue?:string;bedBottomInset?:number}
// Outer edge of the left page resting against the bottom of the housing.
export const housingBottomY=bed.h+10.5

// Each page gets its own dimensions, ruling, red line and physical transform.
// The document and its named notebook profile keep the original measurements.
export function paperForPage(doc:LetterDocument,index:number,bedProfile:BedProfile):PagePaper {
  if(doc.format!=='notebook') {
    const sheet=size(doc),placement=doc.bedPlacement??(doc.format==='a4'&&doc.orientation==='portrait'?{...a4BodyPlacement}:centered(sheet))
    const margins=fitMargins(sheet,placement,freeArea(bedProfile,paperTopReach(doc.format)),paperMargins(doc,sheet.w,sheet.h))
    return {...doc,bedPlacement:placement,margins:margins??doc.margins,placementIssue:margins?undefined:'Укладка и поля оставляют слишком мало места для строки.'}
  }
  const side=notebookSide(doc,index),face=side==='left'?'lower':'upper'
  const paper:PagePaper={...doc,firstPageSide:side}
  if(doc.notebookLayout==='upright') {
    paper.spread=undefined
    paper.bedPlacement={x:0,y:0,...doc.bedPlacement,rotated:false}
  } else if(doc.orientation==='portrait'&&(doc.spread||!doc.bedPlacement)) {
    if(!placeSpread(paper,bedProfile,face)) {
      paper.spread=undefined
      paper.placementIssue='Эта половина разворота не помещается в рабочей зоне. Проверьте укладку листа.'
    }
  }
  const {w,h}=size(paper),outer=redMargin(paper,side)+1.5
  if(!paper.spread)paper.redMarginMm=outer-1.5
  const saved=paper.margins
  const gridPaper=paper.ruling==='grid'||paper.ruling==='dots'
  const frame=frameInsets(paper,side)
  let left=saved?.left??5,right=saved?.right??5,top=saved?.top??17,bottom=saved?.bottom??10
  if(!paper.spread && index%2) [left,right]=[right,left]
  if(gridPaper) {
    const measured=notebookGrid(doc)
    paper.cellGrid={...measured,left:side==='left'?measured.left:lastCell(notebookSize(paper).w-frame.left-frame.right,measured.right??measured.left,measured.width)}
    const g=pageGrid(paper)!
    left=Math.max(left,g.left);right=Math.max(right,frame.right+lastCell(w-frame.right,g.left,g.width))
    top=g.top
    bottom=frame.bottom+lastCell(h-frame.bottom,g.top,g.height)
    if(h-top-bottom<2*g.height-.00001)paper.placementIssue='На странице нет двух полных клеток для строки. Проверьте размеры сетки.'
  }
  paper.margins={left:Math.max(left,frame.left,side==='left'?outer:0),right:Math.max(right,frame.right,side==='right'?outer:0),
    top:Math.max(top,frame.top),bottom:Math.max(bottom,frame.bottom)}
  if(paper.bedPlacement) {
    // Wrap before applying the physical shift so line endings still clear the bed and printed borders.
    const dx=printOffset(paper,side).x
    const limits=dx?{...paper.margins,
      left:Math.max(paper.margins.left,Math.max(1,frame.left,side==='left'?outer:0)-dx),
      right:Math.max(paper.margins.right,Math.max(1,frame.right,side==='right'?outer:0)+dx)
    }:paper.margins
    const reach=fitMargins({w,h},paper.bedPlacement,freeArea(bedProfile),limits,dx)
    if(!reach)paper.placementIssue=dx?'После поправки недостаточно места для строки. Уменьшите поправку печати или измените укладку.':'Уложите страницу в рабочей зоне плоттера.'
    else if(!gridPaper)paper.margins=reach
    else {
      const g=pageGrid(paper)!
      paper.margins.left=reach.left
      paper.margins.right=reach.right
      paper.margins.top=g.top+Math.ceil((reach.top-g.top-.00001)/g.height)*g.height
      const availableEnd=g.top+Math.floor((h-reach.bottom-g.top+.00001)/g.height)*g.height
      if(availableEnd-paper.margins.top<2*g.height-.00001)paper.placementIssue='В этой укладке плоттеру недоступны две полные клетки. Проверьте положение листа.'
      else if(h-availableEnd>bottom+.00001)paper.bedBottomInset=h-availableEnd
    }
  }
  return paper
}
export function placeSpread(doc:LetterDocument,profile:BedProfile,side:Spread['side'],changes:Partial<Spread>={}) {
  const paper={...doc,format:'notebook' as const,orientation:'portrait' as const}
  if(doc.format!=='notebook') {paper.notebookSize={w:148,h:208.5};paper.ruling='grid'}
  const dims=notebookSize(paper)
  const step=rulingStep(paper)
  const widths={upper:dims.w,lower:dims.w,...doc.spread?.widths,...changes.widths}
  const firstRuleX=bed.w-dims.h+(pageGrid(paper)?.top??0)
  const foldY=housingBottomY-widths.lower
  const defaults={alignToBody:!doc.spread,firstRuleX,foldY,outerMargin:redMargin(doc,notebookSide(doc,0))}
  const spread={...defaults,...paper.spread,side,...changes}
  const outer=changes.outerMargin??spread.outerMargins?.[side]??spread.outerMargin
  spread.outerMargins={upper:redMargin(doc,'right'),lower:redMargin(doc,'left'),...spread.outerMargins,[side]:outer}
  spread.outerMargin=outer
  if(changes.foldY!==undefined||changes.firstRuleX!==undefined)spread.alignToBody=false
  if(spread.alignToBody)Object.assign(spread,{foldY,firstRuleX})
  spread.widths=widths
  dims.w=widths[side]
  const fitted=spreadPage(dims,profile,side,spread.foldY,spread.firstRuleX,outer,step,pageGrid(paper)?.top)
  if(!fitted) return false
  if(doc.spread&&doc.bedPlacement?.anchor)fitted.placement.anchor=doc.bedPlacement.anchor
  const custom=spread.sideMargins?.[side]
  const margins=custom?fitMargins(dims,fitted.placement,freeArea(profile),{...fitted.margins,...custom}):fitted.margins
  if(!margins) return false
  Object.assign(doc,{format:paper.format,orientation:paper.orientation,ruling:paper.ruling,notebookSize:dims,spread,bedPlacement:fitted.placement,margins})
  return true
}
