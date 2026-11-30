import {pointsOnPath} from 'points-on-path'
import type {BedProfile,PenPoint} from '../data/model'
import {freeArea} from './bed'

// The bed SVG's own coordinates are the physical grid in mm, also for a rotated sheet.
export function sheetJob(ink:SVGGElement,profile:BedProfile) {
  const svg=ink.ownerSVGElement
  const screen=svg?.getScreenCTM()
  if(!screen) throw Error('Откройте размещение листа на столе.')
  if((profile.axes?.x&&profile.axes.x!=='right')||(profile.axes?.y&&profile.axes.y!=='down'))
    throw Error('Профиль агента BtWriter рассчитан на +X вправо и +Y вниз.')
  const inverse=screen.inverse(),strokes:PenPoint[][]=[],free=freeArea(profile)
  let count=0
  let previousPath:SVGPathElement|undefined
  for(const path of ink.querySelectorAll('path')) {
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
      const line:PenPoint[]=[]
      for(const [x,y] of subpath) {
        const tx=Number((m.a*x+m.c*y+m.e).toFixed(3)),ty=Number((m.b*x+m.d*y+m.f).toFixed(3))
        if(!Number.isFinite(tx)||!Number.isFinite(ty)) throw Error('Некорректные координаты штриха.')
        if(tx<=free.x+.08||tx>=free.x+free.w-.08||ty<=free.y+.08||ty>=free.y+free.h-.08)
          throw Error('Сдвиньте штрихи внутрь рабочей области. Допуск позиционирования агента — 0,08 мм.')
        const last=line.at(-1)
        if(!last||last[0]!==tx||last[1]!==ty) {
          if(++count>100000) throw Error('Больше 100 000 точек на листе. Уменьшите детализацию рисунка.')
          line.push([tx,ty])
        }
      }
      const previous=strokes.at(-1),end=previous?.at(-1)
      // Coordinates are rounded to 0.001 mm. Preserve genuine gaps and
      // pen lifts inside a glyph, including dots and accents.
      if(index===0 && joinsPrevious && previous && previous.length>1 && end && line.length>1 &&
        Math.hypot(end[0]-line[0][0],end[1]-line[0][1])<=.002) {
        for(let i=1;i<line.length;i++) previous.push(line[i])
      } else strokes.push(line)
      if(index===subpaths.length-1) previousPath=path
    }
  }
  if(!strokes.length) throw Error('На листе нет штрихов для плоттера.')
  return {version:1,device:'BtWriter',space:'grid-mm-right-down',clip:{edge:profile.edge,depth:profile.depth},strokes}
}
