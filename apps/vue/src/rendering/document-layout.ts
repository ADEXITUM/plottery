import {engine,type Pages,type RenderHand,type PenLine} from '../handwriting/engine'
import type {DocumentBlock,LetterDocument,ObjectBox,PaperMargins} from '../data/model'
import {pageGrid,size} from '../data/notebook-paper'
import type {PagePaper} from '../plotter/notebook-layout'
import {inkBounds} from '../plotter/bed'
import {ascender,lineMetrics} from './margins'
import {mathDrawing} from './math-blocks'
import {tableDrawing} from './table'
import {diagramDrawing} from './diagram'
import {sketchDrawing} from './sketch'
import {figureSpace,fitFigure,type FigureSpace} from './figure-size'
import {element,type BlockDrawing} from './block-drawing'

const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))
type Figure=ObjectBox & {block:DocumentBlock;drawing:BlockDrawing;zoom:number}
export interface WritingLine {page:number;index:number;paragraph:number;y:number;rise:number;fall:number;offsets:number[];xs:number[]}
export interface PlacementSite {after:number|null;row:number}
export interface DocumentPages extends Pages {
  imageSpace:(id:string,after:number|null)=>FigureSpace
  firstMissing?:{start:number;end:number}
  paper:(index:number)=>PagePaper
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
  const floating=!!block.mode && block.mode!=='flow'
  const {maxW,maxH}=figureSpace(w,h,margins,floating)
  const drawing=block.kind==='table'?tableDrawing(block,hand,maxW):block.kind==='diagram'?diagramDrawing(block,hand,120):
    block.kind==='sketch'?sketchDrawing(block.drawing,hand,maxW):mathDrawing(block,hand,maxW)
  const {width,height,zoom}=fitFigure(drawing,{maxW,maxH,width:block.width,height:block.height})
  const p=block.position
  return {block,drawing,width,height,zoom,
    page:floating?Math.max(0,Math.trunc(p?.page??0)):0,x:floating?clamp(p?.x??margins.left,2,w-width-2):margins.left,y:floating?clamp(p?.y??margins.top+ascender,2,h-height-2):0}
}
function paintFigure(f:Figure,interactive:boolean) {
  const group=element('g',{'data-block-id':f.block.id,'data-mode':f.block.mode??'flow',transform:'translate('+f.x+' '+f.y+')'})
  if(interactive) group.append(element('rect',{class:'block-hit',width:f.width,height:f.height,fill:'transparent',stroke:'none'}))
  const art=f.drawing.draw(interactive)
  art.setAttribute('transform','scale('+f.zoom+')');group.append(art)
  return group
}

// Custom glyphs, accents and pen variation can exceed the nominal cap height.
// Measure edge rows once and keep every stroke inside the full-cell rectangle.
function edgeRowScale(g:SVGGElement,scale:number,above:number,below:number) {
  const probe=element('svg',{'aria-hidden':'true'})
  probe.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden;pointer-events:none'
  probe.append(g);document.body.append(probe)
  try{
    const ink=inkBounds(g)
    if(!ink)return scale
    return Math.min(scale,above/Math.max(.001,54-ink.y),below/Math.max(.001,ink.y+ink.h-54))
  }finally{probe.remove()}
}
function corridor(start:number,end:number,y:number,floats:Figure[],rise:number,fall:number) {
  let left=start,bestX=left,bestW=0
  for(const f of floats) {
    if(f.y+f.height+1<y-rise||f.y-1>y+fall) continue
    const right=clamp(f.x-2,start,end)
    if(right-left>bestW) {bestW=right-left;bestX=left}
    left=Math.max(left,clamp(f.x+f.width+2,start,end))
  }
  return end-left>=bestW?{x:left,width:end-left}:{x:bestX,width:bestW}
}

function justify(segment:PenLine,chars:string[],width:number) {
  const {first,end,stops}=segment
  let left=first,right=end
  while(left<right && /\s/u.test(chars[left])) left++
  while(right>left && /\s/u.test(chars[right-1])) right--
  const gaps:number[]=[]
  for(let i=left+1;i<right;i++) if(chars[i]===' ' && chars[i+1]!==' ') gaps.push(i)
  const extra=width-stops[right-first]
  if(!gaps.length || extra<=0) return
  let passed=0
  for(let i=1;i<stops.length;i++) {
    if(gaps[passed]===first+i-1) passed++
    stops[i]=Math.min(width,stops[i]+extra*passed/gaps.length)
  }
}
export function compose(doc:LetterDocument,hand:RenderHand,w:number,h:number,pitch:number,paperAt?:(i:number)=>PagePaper):DocumentPages {
  const snake=doc.snakeRows===true
  const pen=engine.writer(doc.text,hand),offsets=sourceOffsets(doc.text,pen.chars)
  const rawLines=doc.text.replace(/\r\n?/g,'\n').split('\n'),nonempty=rawLines.filter(s=>s.trim()).length
  function measure(index:number) {
    const paper:PagePaper=paperAt?.(index)??doc, dims=paperAt?size(paper):{w,h}
    const area=paper.bedBottomInset&&paper.margins?{...paper,margins:{...paper.margins,bottom:paper.bedBottomInset}}:paper
    return lineMetrics(area,dims.w,dims.h,pageGrid(paper))
  }
  const measurements=[measure(0),measure(1)]
  let layout=measurements[0]
  function prepareAt(block:DocumentBlock,page:number) {
    const m=measurements[page%2]
    return prepare(block,hand,m.w,m.h,m.margins)
  }
  const figures=doc.blocks.map(b=>prepareAt(b,Math.max(0,Math.trunc(b.position?.page??0))))
  const boxes=new Map(figures.map(f=>[f.block.id,f]))
  const issues=figures.flatMap(f=>f.drawing.error?[f.drawing.error]:[])
  interface Sheet {figures:Figure[];lines:WritingLine[];sites:PlacementSite[];runs:(Figure|{line:WritingLine;segment:PenLine;scaleY?:number})[]}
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
  let page=0,top=layout.baseline-layout.rise,inkBottom=top-1
  function nextPage() {page++;layout=measurements[page%2];sheet(page);top=layout.baseline-layout.rise;inkBottom=top-1}
  function place(after:number|null) {
    for(const f of anchored.get(after)??[]) {
      Object.assign(f,prepareAt(f.block,page))
      let y=Math.max(inkBottom+1,top)
      while(true) {
        const usable=layout.w-layout.margins.left-layout.margins.right
        if(f.block.autoWrap&&f.block.kind==='sketch'&&after!==null&&after<nonempty&&usable>=76){
          if(f.width>usable*.46){
            const factor=usable*.46/f.width
            f.width*=factor;f.height*=factor;f.zoom*=factor
          }
          f.x=layout.w-layout.margins.right-f.width
        }
        for(const obstacle of [...(exclusions[page]??[])].sort((a,b)=>a.y-b.y)) {
          if(f.x+f.width>obstacle.x && f.x<obstacle.x+obstacle.width && y<obstacle.y+obstacle.height && y+f.height>obstacle.y)
            y=obstacle.y+obstacle.height+1
        }
        if(y+f.height<=layout.bottom+.00001) break
        nextPage();Object.assign(f,prepareAt(f.block,page));y=layout.margins.top
      }
      f.page=page;f.y=y;sheet(page).runs.push(f)
      if(f.block.autoWrap&&f.x>layout.margins.left){
        const list=exclusions[page]??=[]
        list.push(f);list.sort((a,b)=>a.x-b.x)
      }else {inkBottom=y+f.height;top=inkBottom+1}
    }
  }
  sheet(0).sites.push({after:0,row:-.7});place(0)
  let first=0,paragraph=0,ordinal=0
  while(true) {
    const {baseline,bottom,scale,rise,fall,margins,w}=layout
    let y=baseline+Math.ceil((top+rise-baseline-.00001)/pitch)*pitch
    if(y+fall>bottom+.00001 && doc.text){nextPage();continue}
    y=Math.min(y,bottom-fall)
    const room=corridor(margins.left,w-margins.right,y,exclusions[page]??[],rise,fall)
    if(room.width<8&&doc.text){top=y+pitch-rise;continue}
    const style=doc.paragraphStyles?.[paragraph]
    const narrowed=room.width<w-margins.left-margins.right-.001
    const indent=Math.min(room.width*.28,Math.max(0,Math.min(3,style?.indent??0))*6)
    room.width-=indent;room.x+=indent
    if(style?.heading&&(first===0||pen.chars[first-1]==='\n')&&y>baseline+.001&&rawLines[paragraph+1]?.trim()&&!doc.paragraphStyles?.[paragraph+1]?.pageBreakBefore){
      let at=first,needed=0
      while(at<pen.chars.length&&needed<4){
        const part=pen.take(at,room.width/scale)
        needed++
        if(part.next!==part.end||part.next<=at)break
        at=part.next
      }
      if(y+needed*pitch+fall>bottom&&baseline+needed*pitch+fall<=bottom){nextPage();continue}
    }
    const segment=pen.take(first,room.width/scale)
    if(narrowed && segment.stops.at(-1)!*scale>room.width+.00001){top=y+pitch-rise;continue}
    const used=segment.stops.at(-1)!*scale,align=doc.alignments?.[paragraph]
    if(align==='justify' && segment.next===segment.end && segment.end<pen.chars.length)
      justify(segment,pen.chars,room.width/scale)
    const shift=Math.max(0,room.width-used)*(align==='right'?1:align==='center'?.5:0)
    const x=room.x+shift
    const line:WritingLine={page,index:writing.length,paragraph,y,rise,fall,offsets:offsets.slice(first,segment.end+1),xs:segment.stops.map(s=>x+s*scale)}
    writing.push(line);sheet(page).lines.push(line);sheet(page).runs.push({line,segment})
    if(doc.text) {inkBottom=y+fall;top=y+pitch-rise}
    const hardBreak=segment.next!==segment.end
    if(hardBreak || segment.end===pen.chars.length) {
      if(rawLines[paragraph]?.trim()) {
        ordinal++;sheet(page).sites.push({after:ordinal,row:(y-baseline)/pitch+.4});place(ordinal)
      }
      paragraph++
      // Apply once at the paragraph boundary, before testing the next row's fit.
      if(hardBreak&&doc.paragraphStyles?.[paragraph]?.pageBreakBefore&&rawLines[paragraph]?.trim()&&ordinal)nextPage()
    }
    if(!hardBreak && segment.end===pen.chars.length) break
    first=segment.next
  }
  place(null)
  sheet(page).sites.push({after:null,row:Math.min((layout.bottom-layout.baseline)/pitch,(top-layout.baseline)/pitch+.6)})
  const missing=pen.absent.length?pen.chars.indexOf(pen.absent[0]):-1
  return {
    imageSpace(id,after){
      const figure=boxes.get(id),block=figure?.block
      const index=figure?.page??sheets.findIndex(s=>s.sites.some(site=>site.after===after))
      const {w,h,margins}=measurements[Math.max(0,index)%2]
      return {...figureSpace(w,h,margins,!!block?.mode&&block.mode!=='flow'),width:block?.width,height:block?.height}
    },
    firstMissing:missing<0?undefined:{start:offsets[missing],end:offsets[missing+1]},
    count:sheets.length,absent:pen.absent,issues,writing,pageLines:i=>sheets[i].lines,paper:i=>paperAt?.(i)??doc,
    box:id=>{const f=boxes.get(id);return f&&{x:f.x,y:f.y,page:f.page,width:f.width,height:f.height}},pageOf:id=>boxes.get(id)?.page??-1,
    blockRow:(i,id)=>{const f=boxes.get(id);return f?.page===i?(f.y-measurements[i%2].baseline)/pitch:undefined},
    sites:i=>sheets[i].sites,
    text:i=>sheets[i].runs.map(run=>'line' in run?doc.text.slice(offsets[run.segment.first],offsets[run.segment.next]):'\n'+run.drawing.description+'\n').join('')+
      sheets[i].figures.map(f=>'\n'+f.drawing.description).join(''),
    flow(i,interactive=false,styleLine) {
      const {scale,bottom,margins}=measurements[i%2],grid=pageGrid(paperAt?.(i)??doc)
      const flow=element('g',{fill:'none','stroke-linecap':'round','stroke-linejoin':'round'})
      const current=sheets[i]
      for(const f of current.figures) if(f.block.mode==='behind') flow.append(paintFigure(f,interactive))
      let reverse=false
      for(const run of current.runs) {
        if('line' in run) {
          const spans=doc.marks?.filter(m=>m.start<offsets[run.segment.end]&&m.end>offsets[run.segment.first])??[]
          const accents=spans.filter(m=>m.kind==='accent')
          const g=pen.paint(run.segment,interactive,accents.length?i=>accents.some(m=>m.start<offsets[i+1]&&m.end>offsets[i]):undefined)
          g.removeAttribute('stroke')
          const above=run.line.y-margins.top,below=bottom-run.line.y
          if(grid && (above<3*grid.height||below<2*grid.height))
            run.scaleY??=edgeRowScale(g,scale,above,below)
          const sy=run.scaleY??scale
          styleLine?.(g,run.segment.first)
          g.setAttribute('transform','translate('+(run.line.xs[0]-14*scale)+' '+(run.line.y-54*sy)+') scale('+scale+' '+sy+')')
          const format=doc.paragraphStyles?.[run.line.paragraph]
          if(format?.heading)g.setAttribute('data-heading','')
          if(format?.accent){g.setAttribute('data-accent','');g.setAttribute('stroke','#a5314b')}
          if(format?.underline||format?.heading){
            const len=run.segment.stops.at(-1)??0
            const y=54+Math.min(12,run.line.fall/sy*.86)
            if(len>0)g.append(element('path',{d:'M14 '+y+'h'+len,'stroke-width':format.heading?2.7:1.6,'data-underline':''}))
          }
          if(!format?.underline&&!format?.heading)for(const mark of spans){
            if(mark.kind!=='underline')continue
            const from=run.line.offsets.findIndex((_,j)=>run.line.offsets[j+1]>mark.start)
            const last=run.line.offsets.findIndex(pos=>pos>=mark.end)
            const start=run.segment.stops[from],end=run.segment.stops[last<0?run.segment.stops.length-1:last]
            const y=54+Math.min(12,run.line.fall/sy*.86)
            if(end>start)g.append(element('path',{d:'M'+(start+14)+' '+y+'h'+(end-start),'stroke-width':1.6,'data-underline':''}))
          }
          if(snake&&g.querySelector('path')){
            if(reverse)g.setAttribute('data-reverse-row','')
            reverse=!reverse
          }
          flow.append(g)
        } else {
          reverse=false
          flow.append(paintFigure(run,interactive))
        }
      }
      for(const f of current.figures) if(f.block.mode!=='behind') flow.append(paintFigure(f,interactive))
      return flow
    }
  }
}
