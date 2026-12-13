// Browser-side source for the ready-to-run millimetre trajectories in jobs/.
import {engine} from '../../apps/vue/src/handwriting/engine.ts'
import {sheetJob} from '../../apps/vue/src/plotter/sheet-job.ts'
import {freeArea, onBed, sheetTransform} from '../../apps/vue/src/plotter/bed.ts'

export const scenarios = ['contact', 'text', 'rosette', 'lighthouse', 'rows', 'gap', 'hatch']
const grid = 5
const cut = grid / 4
const height = 42 * grid + cut
const redMargin = 3.6 * grid
const fold = 143, bottomX = 210
const widths = {lower:161, upper:160.5}
const clamp = {edge:'left', depth:23}
const hand = {...engine.families.round, seed:17, forms:{}}

function element(tag, attrs = {}) {
  const e = document.createElementNS('http://www.w3.org/2000/svg',tag)
  for (const [name,value] of Object.entries(attrs)) e.setAttribute(name,String(value))
  return e
}

// Sweep both boundary lines too, with at most one grid cell between lines.
function hatchPath(startX, endX, top, bottom, vertical) {
  const span = vertical ? endX-startX : bottom-top
  const intervals = Math.ceil(Math.abs(span)/grid)
  const points = []
  for (let i=0; i<=intervals; i++) {
    const offset = span*i/intervals
    if (vertical) {
      const x = startX+offset
      points.push([x,i%2?bottom:top],[x,i%2?top:bottom])
    } else {
      const y = top+offset
      points.push([i%2?endX:startX,y],[i%2?startX:endX,y])
    }
  }
  return 'M'+points.map(p=>p.join(' ')).join('L')
}

export function makeScenario(id, face) {
  if (!scenarios.includes(id) || !Object.hasOwn(widths,face)) throw Error('Неизвестная проба или сторона')
  const w = widths[face], dims = {w,h:height}
  const placement = id==='hatch'
    ? {x:30,y:40,rotated:false}
    : {x:bottomX-height, y:face==='lower'?fold:fold-w, rotated:true, turn:'left'}
  const paper = onBed({x:0,y:0,...dims},dims,placement), baseY = paper.y+paper.h
  const free = freeArea(clamp)
  const left = Math.max(redMargin+1.5, baseY-(free.y+free.h-7))
  const right = Math.min(w-redMargin-1.5, baseY-(free.y+8))
  const center = (left+right)/2
  // Physical bottom is a ruling. Count working baselines on this same lattice.
  const top = cut + grid*Math.ceil((free.x+9-placement.x-cut)/grid)
  const last = height-2*grid
  const svg = element('svg',{viewBox:'0 0 210 300',width:210,height:300})
  const ink = element('g',{transform:sheetTransform(dims,placement),fill:'none',stroke:'black'})
  svg.append(ink); document.body.append(svg)
  const line = (d) => ink.append(element('path',{d}))
  function write(text, baseline) {
    const pen = engine.writer(text,hand), scale=.18
    if (pen.absent.length) throw Error('Нет начертания для '+pen.absent)
    let first=0
    while (first<pen.chars.length) {
      const row=pen.take(first,(right-left-3)/scale)
      if (baseline>last+.001 || row.next<=first) throw Error('Текст вышел из рабочей области')
      const g=pen.paint(row,false)
      g.setAttribute('transform',`translate(${left+1.5-14*scale} ${baseline-54*scale}) scale(${scale})`)
      ink.append(g); baseline+=2*grid; first=row.next
    }
    return baseline
  }
  try {
    if (id==='hatch') {
      // Actual red margin is on the outside of each page. The first pass
      // starts beside the rule so the raised tip can be used for alignment.
      const ruleSide = face==='lower' ? redMargin+1.5 : w-redMargin-1.5
      const foldSide = face==='lower' ? w-grid : grid
      line(hatchPath(ruleSide,foldSide,grid,height-grid,true))
      line(hatchPath(grid,w-grid,grid,height-grid,false))
      return {...sheetJob(ink,clamp,paper,face),uprightHatch:true}
    } else if (id==='contact') {
      write('Проба пера',top+30)
      const x=left+2, y=top+42
      line(`M${x} ${y} h8 l3 -3 l3 3 h8`)
    } else if (id==='text') {
      write('Утром на метеостанции развернули карту. Наблюдатель отметил направление ветра и записал температуру. Длинное слово «воздухоплавание» едва уместилось в тетради.',top+10)
    } else if (id==='rosette') {
      // One closed stroke: twelve petals with a smaller ripple on each side.
      const pts=[]
      for (let i=0;i<=600;i++) {
        const a=2*Math.PI*(i%600)/600
        const r=21+8*Math.cos(12*a)+2*Math.cos(24*a)
        pts.push((center+r*Math.cos(a)).toFixed(3)+' '+(top+65+r*Math.sin(a)).toFixed(3))
      }
      line('M'+pts.join('L'))
    } else if (id==='lighthouse') {
      const y=write('Маяк у косы',top+10)
      const art=element('g',{transform:`translate(${center-35} ${y})`})
      ink.append(art)
      for (const d of [
        'M2 35 Q12 33 19 29 L28 27 L30 10 H38 L41 27 L49 29 Q54 34 68 33',
        'M28 10 H40 V8 H28 Z M30 8 V4 L34 1 L38 4 V8 M30 4 H38 M34 4 V8',
        'M29 18 L39 14 M29 21 L39 17 M32 27 V23 Q34 20 36 23 V27',
        'M1 39 Q7 36 13 39 T25 39 T37 39 T49 39 T61 39',
        'M46 5 Q49 3 52 7 Q54 3 58 4',
      ]) art.append(element('path',{d}))
      write('К вечеру ветер стих. Над косой зажёгся фонарь, и лодка повернула к берегу.',y+52)
    } else if (id==='rows') {
      write('Верхняя строка',top+5)
      write('Середина листа',cut+22*grid)
      write('Нижняя строка',last)
      for(const y of [top+8, cut+22*grid+3, last+3]) {
        line(`M${left+.5} ${y-3} v3 h6`)
        line(`M${right-6.5} ${y} h6 v-3`)
      }
    } else {
      const u=left+8,v=right-8,a=top+10,b=last-10,m=(a+b)/2
      const points=[[center,m],[u,a],[v,a],[v,b],[center,b],[u,b],[center,m]]
      return {version:2,device:'BtWriter',space:'grid-mm-right-down',clip:clamp,face,home:[30,30],
        paper:[[paper.x,paper.y],[paper.x+paper.w,paper.y+paper.h]],strokes:points.map(([x,y])=>[[placement.x+y,baseY-x]])}
    }
    const job=sheetJob(ink,clamp,paper,face)
    for (const stroke of job.strokes) for (const [x,y] of stroke) {
      if (baseY-y<left-.01 || baseY-y>right+.01 || x<free.x+1 || x>bottomX-5) throw Error('Штрих пересёк поля')
    }
    return job
  } finally {svg.remove()}
}
