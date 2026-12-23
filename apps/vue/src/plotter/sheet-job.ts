import {pointsOnPath} from 'points-on-path'
import {simplify} from 'points-on-curve'
import type {BedProfile,PenPoint,PointMm} from '../data/model'
import {freeArea,topReach,type Rect} from './bed'

// RDP preserves the outline, but can remove a deliberate retrace along the
// same line. Keep turning points where the pen reverses direction.
function simplifyCurve(line:PenPoint[]) {
  if(line.length<=2 || line.length>2048) return line
  let first=0
  const compact:PenPoint[]=[]
  for(let i=1;i<line.length;i++) {
    const [x,y]=line[i],before=line[i-1],after=line[i+1]
    if(after && (x-before[0])*(after[0]-x)+(y-before[1])*(after[1]-y)>=0) continue
    const span=line.slice(first,i+1)
    const reduced=simplify(span,.035)
    const closed=reduced.length===2 && reduced[0][0]===x && reduced[0][1]===y
    const points=closed?span:reduced
    for(let j=first===0?0:1;j<points.length;j++) compact.push([points[j][0],points[j][1]])
    first=i
  }
  return compact
}

// The bed SVG's own coordinates are the physical grid in mm, also for a rotated sheet.
export function sheetJob(ink:SVGGElement,profile:BedProfile,paper:Rect,face?:'upper'|'lower'|'upright-left'|'upright-right',park:PointMm={x:30,y:30},inkTop=topReach) {
  if((profile.axes?.x&&profile.axes.x!=='right')||(profile.axes?.y&&profile.axes.y!=='down'))
    throw Error('Для этого профиля ось X должна быть направлена вправо, а ось Y — вниз.')
  const free=freeArea(profile)
  const strokes=inkStrokes(ink,(tx,ty)=>{
    if(ty<=inkTop+.08) throw Error('Штрих попал в верхнюю слепую зону до Y'+inkTop+'.')
    if(tx<=free.x+.08||tx>=free.x+free.w-.08||(profile.edge==='top'&&ty<=profile.depth+.08)||ty>=free.y+free.h-.08)
      throw Error('Сдвиньте штрихи внутрь рабочей области. Допуск позиционирования агента — 0,08 мм.')
    if(tx<=paper.x+.08||tx>=paper.x+paper.w-.08||ty<=paper.y+.08||ty>=paper.y+paper.h-.08)
      throw Error('Штрих выходит за край листа. Проверьте замер тетради и поля.')
  })
  if(!strokes.length) throw Error('На листе нет штрихов для плоттера.')
  return {version:2,device:'BtWriter',space:'grid-mm-right-down',clip:{edge:profile.edge,depth:profile.depth},
    inkTop:inkTop>topReach?inkTop:undefined,
    home:free.x+.08<park.x && park.x<free.x+free.w-.08 && free.y+.08<park.y && park.y<free.y+free.h-.08?[park.x,park.y]:undefined,
    face,paper:[[paper.x,paper.y],[paper.x+paper.w,paper.y+paper.h]],strokes}
}

// Both the time estimate and the validated job use the same SVG subpaths and joins.
export function inkStrokes(ink:SVGGElement,validate?:(x:number,y:number)=>void) {
  const svg=ink.ownerSVGElement
  const screen=svg?.getScreenCTM()
  if(!screen) throw Error('Откройте размещение листа на столе.')
  const inverse=screen.inverse(),strokes:PenPoint[][]=[]
  let count=0
  // Finish all joins in source order before traversing a row backwards.
  let reverseRow:Element|null=null,rowStart=0
  function finishRow(){
    if(!reverseRow)return
    const row=strokes.splice(rowStart)
    for(let i=row.length-1;i>=0;i--)strokes.push(row[i].reverse())
  }
  let previousPath:SVGPathElement|undefined
  for(const path of ink.querySelectorAll('path')) {
    const row=path.closest?.('[data-reverse-row]')??null
    if(row!==reverseRow){
      finishRow()
      reverseRow=row
      rowStart=strokes.length
      previousPath=undefined
    }
    const mat=path.getScreenCTM(),d=path.getAttribute('d')
    // A join is emitted between its two glyph groups. Only their bordering
    // subpaths are eligible, even when other strokes share an endpoint.
    const joinsPrevious=previousPath && (
      (path.hasAttribute('data-pen-join') && path.previousElementSibling===previousPath.parentElement) ||
      (previousPath.hasAttribute('data-pen-join') && previousPath.nextElementSibling===path.parentElement)
    )
    previousPath=undefined
    if(!d) continue
    if(!mat) throw Error('Не удалось определить положение штриха.')
    const m=inverse.multiply(mat)
    const scale=Math.hypot(m.a,m.b,m.c,m.d)
    if(!Number.isFinite(scale)||scale<=0) throw Error('Некорректный масштаб штриха.')
    // points-on-path splits every moveto. Its Bézier flatness tolerance is squared.
    const subpaths=pointsOnPath(d,(.12/scale)**2)
    for(const [index,subpath] of subpaths.entries()) {
      if(subpath.length<2) continue
      let line:PenPoint[]=[]
      for(const [x,y] of subpath) {
        const tx=Number((m.a*x+m.c*y+m.e).toFixed(3)),ty=Number((m.b*x+m.d*y+m.f).toFixed(3))
        if(!Number.isFinite(tx)||!Number.isFinite(ty)) throw Error('Некорректные координаты штриха.')
        validate?.(tx,ty)
        const last=line.at(-1)
        if(!last||last[0]!==tx||last[1]!==ty) {
          line.push([tx,ty])
        }
      }
      // Validate the dense curve first. Work in bed mm so the tolerance also
      // holds for scaled or rotated glyphs. Keep short closed marks intact.
      if(/[cqsta]/i.test(d)) line=simplifyCurve(line)
      const previous=strokes.at(-1),end=previous?.at(-1)
      // Coordinates are rounded to 0.001 mm. Preserve genuine gaps and
      // pen lifts inside a glyph, including dots and accents.
      if(index===0 && joinsPrevious && previous && previous.length>1 && end && line.length>1 &&
        Math.hypot(end[0]-line[0][0],end[1]-line[0][1])<=.002) {
        for(let i=1;i<line.length;i++) previous.push(line[i])
        count--
      } else strokes.push(line)
      count+=line.length
      if(count>100000) throw Error('Больше 100 000 точек на листе. Уменьшите детализацию рисунка.')
      if(index===subpaths.length-1) previousPath=path
    }
  }
  finishRow()
  return strokes
}
