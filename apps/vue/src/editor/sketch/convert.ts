import {exportToSvg,getNonDeletedElements} from '@excalidraw/excalidraw'
import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types'
import type {SketchContent,SketchMark} from '../../data/model'

function transform(el:SVGGraphicsElement,root:SVGSVGElement) {
  let matrix=new DOMMatrix()
  for(let node:Element|null=el;node && node!==root;node=node.parentElement) {
    const local=(node as SVGGraphicsElement).transform?.baseVal.consolidate()?.matrix
    if(local) matrix=DOMMatrix.fromMatrix(local).multiply(matrix)
  }
  return matrix
}
const supported=new Set(['rectangle','ellipse','diamond','line','arrow','freedraw','text'])
function penPaths(path:SVGPathElement,matrix:DOMMatrix,cutout?:DOMRect):string[] {
  const d=path.getAttribute('d')??''
  const dash=path.getAttribute('stroke-dasharray')?.split(/[ ,]+/).map(Number)
  // RoughJS emits a fresh absolute M on each hatch and each pen lift.
  const parts=d.split(/(?=M)/).filter(Boolean)
  const pattern=dash?.length && dash.every(n=>n>0)?dash:null
  if(!pattern && !cutout) return parts
  const fragments:string[]=[]
  const measure=path.cloneNode(false) as SVGPathElement
  for(const part of parts) {
    measure.setAttribute('d',part)
    const length=measure.getTotalLength()
    for(let pos=0,i=0;pos<length;i++) {
      const end=pattern?Math.min(length,pos+pattern[i%pattern.length]):length
      if(i%2===0) {
        const steps=Math.max(1,Math.ceil((end-pos)/(cutout?1:2)))
        let points:string[]=[]
        for(let j=0;j<=steps;j++) {
          const p=measure.getPointAtLength(pos+(end-pos)*j/steps)
          const world=matrix.transformPoint(p)
          if(cutout && world.x>=cutout.left && world.x<=cutout.right && world.y>=cutout.top && world.y<=cutout.bottom) {
            if(points.length>1) fragments.push('M'+points.join('L'))
            points=[]
          } else points.push(p.x.toFixed(2)+' '+p.y.toFixed(2))
        }
        if(points.length>1) fragments.push('M'+points.join('L'))
      }
      pos=end
    }
  }
  return fragments
}
export async function convertSketch(scene:readonly ExcalidrawElement[]):Promise<SketchContent> {
  const elements=getNonDeletedElements(scene)
  if(!elements.length) throw Error('Добавьте на холст фигуру или штрих.')
  if(elements.some(el=>!supported.has(el.type))) throw Error('Для переноса на лист используйте перо, фигуры, линии, стрелки и текст. Уберите изображение, фрейм или встраиваемый объект.')
  const byId=new Map(elements.map(e=>[e.id,e]))
  // Tag each exported group through the SDK's link wrapper to retain its
  // original pen samples and text metrics. Links never enter the document.
  const tagged=elements.map(el=>({...el,link:'https://plottery.invalid/'+encodeURIComponent(el.id),
    fillStyle:el.fillStyle==='solid'?'hachure' as const:el.fillStyle}))
  const root=await exportToSvg({elements:tagged,files:null,exportPadding:3,skipInliningFonts:true,
    appState:{exportBackground:false,exportWithDarkMode:false,exportEmbedScene:false}})
  const marks:SketchMark[]=[]
  function appendPath(path:SVGPathElement) {
    const masked=path.closest('[mask]')?.getAttribute('mask')?.match(/^url\(#(.+)\)$/)
    const rect=masked && root.getElementById(masked[1])?.querySelector('rect[fill="#000"]')
    const hole=rect?new DOMRect(rect.x.baseVal.value,rect.y.baseVal.value,rect.width.baseVal.value,rect.height.baseVal.value):undefined
    const matrix=transform(path,root)
    for(const d of penPaths(path,matrix,hole)) marks.push({kind:'stroke',transform:matrix.toString(),d})
  }
  for(const a of root.querySelectorAll('a')) {
    const key=a.getAttribute('href')?.split('/').pop()
    const el=key && byId.get(decodeURIComponent(key))
    if(!el || el.opacity===0) continue
    if(el.type==='freedraw') {
      const paths=[...a.querySelectorAll('path')],outline=paths.pop()
      if(!outline || !el.points.length) continue
      for(const hatch of paths) appendPath(hatch)
      const d='M'+el.points.map((p:readonly number[])=>p.join(' ')).join('L')+(el.points.length===1?'l.15 0':'')
      marks.push({kind:'stroke',transform:transform(outline,root).toString(),d})
    } else if(el.type==='line' && el.customData?.plotteryCenterline && el.roughness===0 && !el.roundness &&
        el.strokeStyle==='solid' && el.backgroundColor==='transparent' && !a.querySelector('[mask]')) {
      // Keep an imported polyline as one pen movement after editing its points.
      // RoughJS splits even a straight-sided line into separate SVG segments.
      const stroke=a.querySelector('path')
      if(stroke && el.points.length) marks.push({kind:'stroke',transform:transform(stroke,root).toString(),
        d:'M'+el.points.map((p:readonly number[])=>p.join(' ')).join('L')})
    } else if(el.type==='text') {
      for(const text of a.querySelectorAll('text')) {
        const align=text.getAttribute('text-anchor')
        if(text.textContent) marks.push({kind:'label',transform:transform(text,root).toString(),text:text.textContent,
          x:Number(text.getAttribute('x')),y:Number(text.getAttribute('y')),width:Math.max(1,el.width),size:el.fontSize,align:align==='middle'?.5:align==='end'?1:0})
      }
    } else {
      for(const path of a.querySelectorAll('path')) {
        if(path.closest('defs,mask,clipPath') || path.closest('a')!==a) continue
        appendPath(path)
      }
    }
  }
  if(!marks.length) throw Error('В рисунке нет видимых штрихов.')
  const bounds=root.viewBox.baseVal
  return {elements,width:Math.max(1,bounds.width),height:Math.max(1,bounds.height),marks}
}
