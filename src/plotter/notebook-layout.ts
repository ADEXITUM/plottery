import type {BedProfile,LetterDocument} from '../data/model'
import {notebookGrid,lastCell,notebookSide,pageGrid,redMargin,notebookSize,rulingStep,size} from '../data/notebook-paper'
import {bed,firstCellOnBed,fitMargins,freeArea,measuredSpread,spreadPage,suggestedFirstRule} from './bed'

type Spread=NonNullable<LetterDocument['spread']>
export type PagePaper=LetterDocument & {placementIssue?:string;bedBottomInset?:number}

// Each page gets its own dimensions, ruling, red line and physical transform.
// The document and its named notebook profile keep the original measurements.
export function paperForPage(doc:LetterDocument,index:number,bedProfile:BedProfile):PagePaper {
  if(doc.format!=='notebook')return doc
  const side=notebookSide(doc,index),face=side==='left'?'lower':'upper'
  const paper:PagePaper={...doc,firstPageSide:side}
  if(doc.orientation==='portrait'&&(doc.spread||!doc.bedPlacement)) {
    if(!placeSpread(paper,bedProfile,face)) {
      paper.spread=undefined
      paper.placementIssue='Эта половина разворота не помещается в рабочей зоне. Проверьте укладку листа.'
    }
  }
  const {w,h}=size(paper),outer=redMargin(paper,side)+1.5
  if(!paper.spread)paper.redMarginMm=outer-1.5
  const saved=paper.margins
  const gridPaper=paper.ruling==='grid'||paper.ruling==='dots'
  let left=saved?.left??5,right=saved?.right??5,top=saved?.top??17,bottom=saved?.bottom??10
  if(!paper.spread && index%2) [left,right]=[right,left]
  if(gridPaper) {
    const measured=notebookGrid(doc)
    paper.cellGrid={...measured,left:side==='left'?measured.left:lastCell(notebookSize(paper).w,measured.left,measured.width)}
    const g=pageGrid(paper)!
    left=Math.max(left,g.left);right=Math.max(right,lastCell(w,g.left,g.width))
    top=g.top
    bottom=lastCell(h,g.top,g.height)
    if(h-top-bottom<2*g.height-.00001)paper.placementIssue='На странице нет двух полных клеток для строки. Проверьте размеры сетки.'
  }
  paper.margins={left:side==='left'?Math.max(outer,left):left,right:side==='right'?Math.max(outer,right):right,top,bottom}
  if(gridPaper&&paper.bedPlacement) {
    const reach=fitMargins({w,h},paper.bedPlacement,freeArea(bedProfile),paper.margins)
    if(!reach)paper.placementIssue='Уложите страницу в рабочей зоне плоттера.'
    else if(reach.bottom>bottom) {
      const g=pageGrid(paper)!
      const rows=Math.floor((h-reach.bottom-g.top+.00001)/g.height)
      if(rows>=2)paper.bedBottomInset=h-g.top-rows*g.height
      else paper.placementIssue='В этой укладке плоттеру недоступны две полные клетки. Проверьте положение листа.'
    }
  }
  return paper
}
export function placeSpread(doc:LetterDocument,profile:BedProfile,side:Spread['side'],changes:Partial<Spread>={}) {
  const paper={...doc,format:'notebook' as const,orientation:'portrait' as const}
  if(doc.format!=='notebook') {paper.notebookSize={w:148,h:208.5};paper.ruling='grid'}
  const dims=notebookSize(paper)
  const measuredExample=doc.format!=='notebook'
  const step=rulingStep(paper)
  const firstRuleX=paper.ruling==='grid'||paper.ruling==='dots'?firstCellOnBed(profile,step):suggestedFirstRule(profile,step)
  const defaults={...measuredSpread,firstRuleX,outerMargin:measuredExample?measuredSpread.outerMargin:redMargin(doc,notebookSide(doc,0)),
    foldY:measuredExample?measuredSpread.foldY:Math.max(0,bed.h-dims.w),
    widths:measuredExample?measuredSpread.widths:{upper:dims.w,lower:dims.w}}
  const spread={...defaults,...paper.spread,side,...changes}
  const outer=changes.outerMargin??spread.outerMargins?.[side]??spread.outerMargin
  spread.outerMargins={upper:spread.outerMargin,lower:spread.outerMargin,...spread.outerMargins,[side]:outer}
  spread.outerMargin=outer
  spread.widths={upper:dims.w,lower:dims.w,...spread.widths}
  dims.w=spread.widths[side]!
  const fitted=spreadPage(dims,profile,side,spread.foldY,spread.firstRuleX,outer,step,pageGrid(paper)?.top)
  if(!fitted) return false
  if(doc.spread&&doc.bedPlacement?.anchor)fitted.placement.anchor=doc.bedPlacement.anchor
  const custom=spread.sideMargins?.[side]
  const margins=custom?fitMargins(dims,fitted.placement,freeArea(profile),{...fitted.margins,...custom}):fitted.margins
  if(!margins) return false
  Object.assign(doc,{format:paper.format,orientation:paper.orientation,ruling:paper.ruling,notebookSize:dims,spread,bedPlacement:fitted.placement,margins})
  return true
}
