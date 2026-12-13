import type {CellGrid,LetterDocument,NotebookPaper,NotebookProfile,PaperMargins,PointMm} from './model'

export const defaultGrid:CellGrid={width:5,height:5,left:0,top:0}
export type PageSide='left'|'right'
export type PaperKind=LetterDocument['format']|'a4-notebook'
type PhysicalPaper=NotebookPaper & Pick<LetterDocument,'format'|'firstPageSide'>

export function paperKind(doc:Pick<LetterDocument,'format'|'notebookLayout'>):PaperKind {
  return doc.format==='notebook'&&doc.notebookLayout==='upright'?'a4-notebook':doc.format
}

export function newPaper(kind:PaperKind):NotebookPaper {
  if(kind==='a4-notebook')return {orientation:'portrait',ruling:'grid',notebookLayout:'upright',notebookSize:{w:210,h:297},cellGrid:defaultGrid,redMarginMm:0}
  if(kind==='notebook')return {orientation:'portrait',ruling:'grid',notebookSize:{w:148,h:208.5},cellGrid:defaultGrid}
  return {orientation:'portrait',ruling:'plain'}
}

export function frameInsets(doc:NotebookPaper,side:PageSide) {
  const f=doc.notebookLayout==='upright'?doc.frame:undefined
  const inner=measured(f?.inner,0,200,0),outer=measured(f?.outer,0,200,0)
  return {left:side==='left'?outer:inner,right:side==='left'?inner:outer,
    top:measured(f?.top,0,200,0),bottom:measured(f?.bottom,0,200,0)}
}

export function notebookSide(doc:LetterDocument,index:number):PageSide {
  const legacyRight=doc.spread?doc.spread.side==='upper':doc.bedPlacement?.rotated===false&&!!doc.margins
  const first=doc.firstPageSide??(legacyRight?'right':'left')
  return index%2===0?first:first==='left'?'right':'left'
}
export function redMargin(doc:NotebookPaper,side:PageSide) {
  const oldUpright=doc.bedPlacement?.rotated===false&&doc.margins?Math.max(0,doc.margins.right-1.5):18
  return doc.spread?.outerMargins?.[side==='left'?'lower':'upper']??doc.redMarginMm??doc.spread?.outerMargin??oldUpright
}
// Physical print adjustment in page coordinates (+X right, +Y down).
export function printOffset(paper:NotebookPaper,side:PageSide):PointMm {
  const offset=paper.printOffsets?.[side]
  return offset&&Number.isFinite(offset.x)&&Number.isFinite(offset.y)?offset:{x:0,y:0}
}
// All dimensions here are page-local, before the rotation onto the plotter bed.
export function notebookRedField(doc:LetterDocument) {
  if(doc.format!=='notebook')return
  const side=doc.firstPageSide??'left',{w,h}=size(doc),width=redMargin(doc,side)
  const frame=frameInsets(doc,side)
  return {side,width,x:side==='left'?width:w-width,top:frame.top,bottom:h-frame.bottom}
}

// Legacy upright documents inferred the red line and opening side from text margins.
export function setTextMargins(doc:LetterDocument,margins?:PaperMargins) {
  if(doc.format==='notebook'&&doc.bedPlacement?.rotated===false&&!doc.spread) {
    doc.firstPageSide??=notebookSide(doc,0)
    doc.redMarginMm??=redMargin(doc,'right')
  }
  if(margins)doc.margins=margins
  else delete doc.margins
}

// All measurements are stored with the notebook upright. The far edge is
// determined by the size of the sheet and the position of the first full cell.
export function lastCell(size:number,start:number,step:number) {
  const length=Math.round((size-start)*100),pitch=Math.round(step*100)
  return ((length%pitch)+pitch)%pitch/100
}
export function notebookGrid(doc:NotebookPaper):CellGrid {
  const g=doc.cellGrid
  const width=measured(g?.width,2,20,defaultGrid.width),height=measured(g?.height,2,20,defaultGrid.height)
  const left=measured(g?.left,0,width,0)%width,top=measured(g?.top,0,height,0)%height
  return {width,height,left,top,...(g?.right===undefined?{}:{right:measured(g.right,0,width,left)%width})}
}
export function pageGrid(doc:PhysicalPaper) {
  if(doc.format!=='notebook'||!doc.cellGrid||!['dots','grid'].includes(doc.ruling)) return
  const grid=notebookGrid(doc)
  if(doc.orientation==='portrait'){
    const frame=frameInsets(doc,doc.firstPageSide??'left')
    return {...grid,left:grid.left+frame.left,top:grid.top+frame.top}
  }
  return {width:grid.height,height:grid.width,
    left:lastCell(doc.notebookSize?.h??208.5,grid.top,grid.height),top:grid.left}
}

// Older documents may have edited measurements while still carrying a profile ID.
// Compare physical dimensions independently of placement and the first writing side.
export function selectedNotebook(doc:LetterDocument,profiles:NotebookProfile[]|undefined) {
  if(doc.format!=='notebook'||!doc.notebookProfileId)return
  const saved=profiles?.find(p=>p.id===doc.notebookProfileId)
  if(!saved)return
  function measurements(p:PhysicalPaper) {
    const {w,h}=notebookSize(p),grid=notebookGrid(p)
    return [p.orientation,p.notebookLayout,...Object.values(frameInsets(p,'left')),p.ruling,p.spread?.widths?.lower??w,p.spread?.widths?.upper??w,h,
      redMargin(p,'left'),redMargin(p,'right'),...(p.ruling==='ruled'?[rulingStep(p)]:[]),
      ...(['grid','dots'].includes(p.ruling)?[grid.width,grid.height,grid.left,grid.right??grid.left,grid.top]:[])]
  }
  const original=measurements({...saved.paper,format:'notebook'})
  if(measurements(doc).every((v,i)=>v===original[i]))return saved
}
// Profiles only own physical paper settings. Each document edits its own copy.
export function snapshotPaper(doc:LetterDocument):NotebookPaper {
  const {orientation,notebookSize,notebookLayout,frame,ruling,cellGrid,ruledStep,spread,margins,bedPlacement,redMarginMm,printOffsets}=doc
  return JSON.parse(JSON.stringify({orientation,notebookSize,notebookLayout,frame,ruling,cellGrid,ruledStep,spread,margins,bedPlacement,redMarginMm,printOffsets}))
}
export function applyPaper(doc:LetterDocument,paper:NotebookPaper,id?:string,format:LetterDocument['format']='notebook') {
  Object.assign(doc,{format,notebookProfileId:id,notebookSize:undefined,notebookLayout:undefined,frame:undefined,cellGrid:undefined,
    ruledStep:undefined,spread:undefined,margins:undefined,bedPlacement:undefined,redMarginMm:undefined,printOffsets:undefined},JSON.parse(JSON.stringify(paper)))
}

function measured(v:number|undefined,min:number,max:number,fallback:number) {
  return v!==undefined && Number.isFinite(v) && v>=min && v<=max?v:fallback
}
export function notebookSize(doc:NotebookPaper) {
  return {w:measured(doc.notebookSize?.w,40,500,148),h:measured(doc.notebookSize?.h,40,500,208.5)}
}
export function rulingStep(doc:PhysicalPaper) {
  if(doc.ruling==='grid' || doc.ruling==='dots') return pageGrid(doc)?.height??5
  return doc.ruling==='ruled'?measured(doc.ruledStep,3,20,8):doc.ruling==='narrow'?6:8
}
export function handwritingPercent(doc:LetterDocument) {
  return measured(doc.handwritingPercent,50,150,100)
}
export function writingPitch(doc:LetterDocument) {
  const ratio=handwritingPercent(doc)/100, step=rulingStep(doc)
  if(doc.ruling==='plain')return step*ratio
  return step*Math.ceil((doc.ruling==='grid'||doc.ruling==='dots'?2:1)*ratio)
}
export function size(doc:LetterDocument) {
  const {w,h}=doc.format==='notebook'?notebookSize(doc):doc.format==='a4'?{w:210,h:297}:{w:148,h:210}
  return doc.orientation==='portrait'?{w,h}:{w:h,h:w}
}
