import {engine,type Pages,type RenderHand,type PenLine} from '../handwriting/engine'
import type {DocumentBlock,LetterDocument,ObjectBox,PaperMargins} from '../data/model'
import {ascender,paperMargins} from './margins'
import {mathDrawing} from './math-blocks'
import {diagramDrawing} from './diagram'
import {sketchDrawing} from './sketch'
import {element,type BlockDrawing} from './block-drawing'

const descender=3,scale=.18
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))
type Figure=ObjectBox & {block:DocumentBlock;drawing:BlockDrawing;zoom:number}
export interface WritingLine {page:number;index:number;paragraph:number;y:number;offsets:number[];xs:number[]}
export interface PlacementSite {after:number|null;row:number}
export interface DocumentPages extends Pages {
  issues:string[];pageOf:(id:string)=>number;blockRow:(page:number,id:string)=>number|undefined
  box:(id:string)=>ObjectBox|undefined;sites:(page:number)=>PlacementSite[]
  writing:WritingLine[];pageLines:(page:number)=>WritingLine[]
}

// The input uses UTF-16 positions. The pen shapes NFC code points.
function sourceOffsets(raw:string,chars:string[]) {
  const offsets=[0]
  if(raw===raw.normalize('NFC') && !raw.includes('\r')) {
    for(const c of chars) offsets.push(offsets.at(-1)!+c.length)
  } else {
    for(const {segment,index} of new Intl.Segmenter().segment(raw)) {
      const normalized=Array.from(segment.normalize('NFC').replace(/\r\n?/g,'\n'))
      let cursor=index
      for(const [i,c] of normalized.entries()) {
        cursor=i===normalized.length-1?index+segment.length:Math.min(index+segment.length,cursor+c.length)
        offsets.push(cursor)
      }
    }
  }
  return offsets
}

function prepare(block:DocumentBlock,hand:RenderHand,w:number,h:number,margins:PaperMargins):Figure {
  const floating=block.mode && block.mode!=='flow', maxW=floating?w-4:w-margins.left-margins.right, maxH=floating?h-4:h-margins.top-margins.bottom
  const drawing=block.kind==='diagram'?diagramDrawing(block,hand,120):
    block.kind==='sketch'?sketchDrawing(block.drawing,hand,maxW):mathDrawing(block,hand,maxW)
  const aspect=drawing.width/drawing.height
  const width=clamp(block.width??(block.height===undefined?drawing.width:clamp(block.height,4,maxH)*aspect),8,maxW)
  const height=clamp(block.height??width/aspect,4,maxH)
  const p=block.position
  return {block,drawing,width,height,zoom:Math.min(width/drawing.width,height/drawing.height),
    page:floating?Math.max(0,Math.trunc(p?.page??0)):0,x:floating?clamp(p?.x??margins.left,2,w-width-2):margins.left,y:floating?clamp(p?.y??margins.top+ascender,2,h-height-2):0}
}
function paintFigure(f:Figure,interactive:boolean) {
  const group=element('g',{'data-block-id':f.block.id,'data-mode':f.block.mode??'flow',transform:'translate('+f.x+' '+f.y+')'})
  if(interactive) group.append(element('rect',{class:'block-hit',width:f.width,height:f.height,fill:'transparent',stroke:'none'}))
  const art=f.drawing.draw(interactive)
  art.setAttribute('transform','scale('+f.zoom+')');group.append(art)
  return group
}
function corridor(start:number,end:number,y:number,floats:Figure[]) {
  let left=start,bestX=left,bestW=0
  for(const f of floats) {
    if(f.block.mode!=='wrap'||f.y+f.height+1<y-ascender||f.y-1>y+descender) continue
    const right=clamp(f.x-2,start,end)
    if(right-left>bestW) {bestW=right-left;bestX=left}
    left=Math.max(left,clamp(f.x+f.width+2,start,end))
  }
  return end-left>=bestW?{x:left,width:end-left}:{x:bestX,width:bestW}
}
export function compose(doc:LetterDocument,hand:RenderHand,w:number,h:number,pitch:number):DocumentPages {
  const pen=engine.writer(doc.text,hand),offsets=sourceOffsets(doc.text,pen.chars)
  const rawLines=doc.text.replace(/\r\n?/g,'\n').split('\n'),nonempty=rawLines.filter(s=>s.trim()).length
  const margins=paperMargins(doc,w,h),baseline=margins.top+ascender
  const figures=doc.blocks.map(b=>prepare(b,hand,w,h,margins))
  const boxes=new Map(figures.map(f=>[f.block.id,f]))
  const issues=figures.flatMap(f=>f.drawing.error?[f.drawing.error]:[])
  interface Sheet {figures:Figure[];lines:WritingLine[];sites:PlacementSite[];runs:(Figure|{line:WritingLine;segment:PenLine})[]}
  const sheets:Sheet[]=[],writing:WritingLine[]=[]
  function sheet(i:number):Sheet {
    while(sheets.length<=i) sheets.push({figures:[],lines:[],sites:[],runs:[]})
    return sheets[i]
  }
  const anchored=new Map<number|null,Figure[]>()
  for(const f of figures) {
    if(f.block.mode && f.block.mode!=='flow') {sheet(f.page).figures.push(f);continue}
    const after=f.block.after!==null&&f.block.after<=nonempty?f.block.after:null
    if(!anchored.has(after)) anchored.set(after,[])
    anchored.get(after)!.push(f)
  }
  // Only exclusion calculations need left-to-right order. Paint order follows the document.
  const exclusions=sheets.map(s=>s.figures.filter(f=>f.block.mode==='wrap').sort((a,b)=>a.x-b.x))
  let page=0,top=baseline-ascender,inkBottom=top-1
  const bottom=h-margins.bottom
  function nextPage() {page++;sheet(page);top=baseline-ascender;inkBottom=top-1}
  function place(after:number|null) {
    for(const f of anchored.get(after)??[]) {
      let y=Math.max(inkBottom+1,top)
      while(true) {
        for(const obstacle of [...(exclusions[page]??[])].sort((a,b)=>a.y-b.y)) {
          if(f.x+f.width>obstacle.x && f.x<obstacle.x+obstacle.width && y<obstacle.y+obstacle.height && y+f.height>obstacle.y)
            y=obstacle.y+obstacle.height+1
        }
        if(y+f.height<=bottom+.00001) break
        nextPage();y=top
      }
      f.page=page;f.y=y;sheet(page).runs.push(f);inkBottom=y+f.height;top=inkBottom+1
    }
  }
  sheet(0).sites.push({after:0,row:-.7});place(0)
  let first=0,paragraph=0,ordinal=0
  while(true) {
    let y=baseline+Math.ceil((top+ascender-baseline-.00001)/pitch)*pitch
    if(y+descender>bottom && doc.text){nextPage();continue}
    y=Math.min(y,bottom-descender)
    const room=corridor(margins.left,w-margins.right,y,exclusions[page]??[])
    if(room.width<8&&doc.text){top=y+pitch-ascender;continue}
    const segment=pen.take(first,room.width/scale)
    if(room.width<w-margins.left-margins.right && segment.stops.at(-1)!*scale>room.width+.00001){top=y+pitch-ascender;continue}
    const used=segment.stops.at(-1)!*scale,align=doc.alignments?.[paragraph]
    const shift=Math.max(0,room.width-used)*(align==='right'?1:align==='center'?.5:0)
    const x=room.x+shift
    const line:WritingLine={page,index:writing.length,paragraph,y,offsets:offsets.slice(first,segment.end+1),xs:segment.stops.map(s=>x+s*scale)}
    writing.push(line);sheet(page).lines.push(line);sheet(page).runs.push({line,segment})
    if(doc.text) {inkBottom=y+descender;top=y+pitch-ascender}
    const hardBreak=segment.next!==segment.end
    if(hardBreak || segment.end===pen.chars.length) {
      if(rawLines[paragraph]?.trim()) {
        ordinal++;sheet(page).sites.push({after:ordinal,row:(y-baseline)/pitch+.4});place(ordinal)
      }
      paragraph++
    }
    if(!hardBreak && segment.end===pen.chars.length) break
    first=segment.next
  }
  place(null)
  sheet(page).sites.push({after:null,row:Math.min((bottom-baseline)/pitch,(top-baseline)/pitch+.6)})
  return {
    count:sheets.length,absent:pen.absent,issues,writing,pageLines:i=>sheets[i].lines,
    box:id=>{const f=boxes.get(id);return f&&{x:f.x,y:f.y,page:f.page,width:f.width,height:f.height}},pageOf:id=>boxes.get(id)?.page??-1,
    blockRow:(i,id)=>{const f=boxes.get(id);return f?.page===i?(f.y-baseline)/pitch:undefined},
    sites:i=>sheets[i].sites,
    text:i=>sheets[i].runs.map(run=>'line' in run?doc.text.slice(offsets[run.segment.first],offsets[run.segment.next]):'\n'+run.drawing.description+'\n').join('')+
      sheets[i].figures.map(f=>'\n'+f.drawing.description).join(''),
    flow(i,interactive=false) {
      const flow=element('g',{fill:'none','stroke-linecap':'round','stroke-linejoin':'round'})
      const current=sheets[i]
      for(const f of current.figures) if(f.block.mode==='behind') flow.append(paintFigure(f,interactive))
      for(const run of current.runs) {
        if('line' in run) {
          const g=pen.paint(run.segment,interactive)
          g.removeAttribute('stroke')
          g.setAttribute('transform','translate('+(run.line.xs[0]-14*scale)+' '+(run.line.y-54*scale)+') scale('+scale+')')
          flow.append(g)
        } else flow.append(paintFigure(run,interactive))
      }
      for(const f of current.figures) if(f.block.mode!=='behind') flow.append(paintFigure(f,interactive))
      return flow
    }
  }
}

