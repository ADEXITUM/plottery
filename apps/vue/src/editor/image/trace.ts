import {connectedTrails} from '../../rendering/image-strokes.ts'
import type {PenPoint,TracedDrawing} from '../../data/model'

export interface GrayImage {width:number;height:number;gray:Uint8Array}
export interface TraceOptions {threshold:number;clean:boolean;shade?:boolean;simplifyDense?:boolean;smooth?:boolean;detail?:boolean;preserve?:Uint8Array;labelLines?:PenPoint[][]}
export interface TracePreview {drawing:TracedDrawing;offset:PenPoint;hatchCount:number;omitted?:number;joined?:number;bridges?:PenPoint[][]}
export const maxSide=896
const maxStrokes=1200,maxVertices=24000

// Pick the middle of the best separation interval so that a clean black/white
// drawing starts with a useful range on both sides of the slider.
export function initialThreshold(gray:Uint8Array) {
  const bins=new Uint32Array(256)
  let sum=0
  for(const v of gray) {bins[v]++;sum+=v}
  let count=0,partial=0,best=0,low=160,high=160
  for(let t=0;t<255;t++) {
    count+=bins[t];partial+=t*bins[t]
    if(!count||count===gray.length) continue
    const delta=partial/count-(sum-partial)/(gray.length-count)
    const score=count*(gray.length-count)*delta*delta
    if(score>best){best=score;low=high=t}
    else if(score===best) high=t
  }
  return Math.min(254,Math.round((low+high)/2))
}

// Neighbours run clockwise from north. The outer one-pixel frame stays white.
const bitCount=Uint8Array.from({length:256},(_,mask)=>mask.toString(2).replace(/0/g,'').length)
const thinningTables=[0,1].map(phase=>Uint8Array.from({length:256},(_,mask)=>{
  const neighbours=bitCount[mask]
  if(neighbours<2||neighbours>6) return 0
  const rotated=(mask>>1)|((mask&1)<<7)
  if(bitCount[mask&~rotated]!==1) return 0
  const n=mask&1,e=mask&4,s=mask&16,w=mask&64
  return Number(phase===0?!(n&&e&&s || e&&s&&w):!(n&&e&&w || n&&s&&w))
}))
function neighbourMask(mask:Uint8Array,p:number,stride:number) {
  return mask[p-stride] | mask[p-stride+1]<<1 | mask[p+1]<<2 | mask[p+stride+1]<<3 |
    mask[p+stride]<<4 | mask[p+stride-1]<<5 | mask[p-1]<<6 | mask[p-stride-1]<<7
}
function skeleton(mask:Uint8Array,pixels:Int32Array,stride:number,steps:number[],clean:boolean,protectedPixels?:Uint8Array) {
  const seen=new Uint8Array(mask.length),queue=new Int32Array(pixels.length)
  for(const seed of pixels) {
    if(seen[seed]) continue
    let end=1
    queue[0]=seed;seen[seed]=1
    for(let i=0;i<end;i++) for(const step of steps) {
      const q=queue[i]+step
      if(mask[q]&&!seen[q]) {seen[q]=1;queue[end++]=q}
    }
    if(clean && end<5 && !queue.subarray(0,end).some(p=>protectedPixels?.[p]===1)) {
      for(let i=0;i<end;i++) mask[queue[i]]=0
    } else if(end>2 && !thin(mask,queue,end,stride)) {
      // Parallel thinning can erase a two-by-two dot in a single pass.
      mask[seed]=1
    }
  }
  return pixels.filter(p=>mask[p])
}
function thin(mask:Uint8Array,pixels:Int32Array,count:number,stride:number) {
  const remove=new Int32Array(count)
  let changed=true
  while(changed) {
    changed=false
    for(const table of thinningTables) {
      let live=0,n=0
      for(let i=0;i<count;i++) {
        const p=pixels[i]
        if(!mask[p]) continue
        if(table[neighbourMask(mask,p,stride)]) remove[n++]=p
        else pixels[live++]=p
      }
      for(let i=0;i<n;i++) mask[remove[i]]=0
      count=live
      if(n) changed=true
    }
  }
  return count
}

function simplify(points:PenPoint[]) {
  if(points.length<3) return points
  const last=points.length-1,keep=new Uint8Array(points.length),work=[0,last]
  keep[0]=keep[last]=1
  while(work.length) {
    const end=work.pop()!,start=work.pop()!
    const [x,y]=points[start],dx=points[end][0]-x,dy=points[end][1]-y,span=dx*dx+dy*dy
    let furthest=-1,error=.65**2
    for(let i=start+1;i<end;i++) {
      const px=points[i][0]-x,py=points[i][1]-y
      const t=span?Math.max(0,Math.min(1,(px*dx+py*dy)/span)):0
      const square=(px-t*dx)**2+(py-t*dy)**2
      if(square>error){error=square;furthest=i}
    }
    if(furthest>=0){keep[furthest]=1;work.push(start,furthest,furthest,end)}
  }
  return points.filter((_,i)=>keep[i])
}

// Average a neighbourhood comparable to the pen spacing. An integral image
// keeps the work per sample constant even for a large scan.
function localMean({width,height,gray}:GrayImage,radius:number) {
  const stride=width+1,sum=new Uint32Array(stride*(height+1)),mean=new Uint8Array(gray.length)
  for(let y=0;y<height;y++) {
    let row=0
    for(let x=0;x<width;x++) {
      row+=gray[y*width+x]
      sum[(y+1)*stride+x+1]=row+sum[y*stride+x+1]
    }
  }
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const left=Math.max(0,x-radius),right=Math.min(width,x+radius+1)
    const top=Math.max(0,y-radius),bottom=Math.min(height,y+radius+1)
    const total=sum[bottom*stride+right]-sum[bottom*stride+left]-sum[top*stride+right]+sum[top*stride+left]
    mean[y*width+x]=Math.round(total/((bottom-top)*(right-left)))
  }
  return mean
}

// A grayscale opening of the ink removes pen-width ridges from the tone
// field. Those ridges already have a contour and need no transverse ticks.
function broadTone({width,height,gray}:GrayImage,radius:number) {
  let source=gray,target=new Uint8Array(gray.length)
  const scratch=new Uint8Array(gray.length)
  for(const erodeInk of [true,false]) {
    for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
      let value=source[y*width+x]
      const end=Math.min(width-1,x+radius)
      for(let k=Math.max(0,x-radius);k<=end;k++) {
        const adjacent=source[y*width+k]
        value=erodeInk?Math.max(value,adjacent):Math.min(value,adjacent)
      }
      scratch[y*width+x]=value
    }
    for(let x=0;x<width;x++) for(let y=0;y<height;y++) {
      let value=scratch[y*width+x]
      const end=Math.min(height-1,y+radius)
      for(let k=Math.max(0,y-radius);k<=end;k++) {
        const adjacent=scratch[k*width+x]
        value=erodeInk?Math.max(value,adjacent):Math.min(value,adjacent)
      }
      target[y*width+x]=value
    }
    if(erodeInk){source=target;target=new Uint8Array(gray.length)}
  }
  return target
}

function toneLines(image:GrayImage,mean:Uint8Array,pitch:number,limit:number):PenPoint[][] {
  const {width,height,gray}=image
  const histogram=new Uint32Array(256)
  for(const level of gray) histogram[level]++
  let paper=255,bright=histogram[paper]
  while(paper>0&&bright<gray.length*.1) bright+=histogram[--paper]
  const broad=broadTone(image,Math.max(1,Math.round(pitch*.56)))
  const tone=broad.map((g,i)=>Math.max(g,Math.round(.35*g+.65*mean[i])))
  const lines:PenPoint[][]=[]
  const darknessLayers=[.90,.59,.77,.59]
  function pass(cross:boolean) {
    const gap=pitch*Math.SQRT2*(cross?1.45:1)
    const sample=Math.min(1,pitch/3)
    for(let row=0,diagonal=gap/2;diagonal<width+height-2;row++,diagonal+=gap) {
      // Successive parallel tracks switch on as the source gets darker.
      const cutoff=paper*(cross ? .46 : darknessLayers[row%4])
      const left=Math.max(0,diagonal-height+1),right=Math.min(width-1,diagonal)
      const onLine=(x:number):PenPoint=>[x,cross?height-1-diagonal+x:diagonal-x]
      let start:number|undefined
      const spans:PenPoint[][]=[]
      for(let x=left;x<=right+sample;x+=sample) {
        const col=Math.min(right,x),y=cross?height-1-diagonal+col:diagonal-col
        const ink=x<=right && tone[Math.round(y)*width+Math.round(col)]<cutoff
        if(ink && start===undefined) start=Math.max(left,x-sample/2)
        if(!ink && start!==undefined) {
          const end=Math.min(right,x-sample/2)
          if((end-start)*Math.SQRT2>=pitch*1.25) {
            spans.push([onLine(start),onLine(end)])
            if(lines.length+spans.length>limit) throw Error('Штриховка слишком подробная для одного рисунка. Выключите её или выберите фрагмент поменьше.')
          }
          start=undefined
        }
      }
      // On alternate tracks the pen starts from the nearby side of the paper.
      if(row%2) {spans.reverse();for(const stroke of spans) stroke.reverse()}
      for(const stroke of spans) lines.push(stroke)
    }
  }
  pass(false);pass(true)
  return lines
}

// Recover a subpixel centre from the original grey samples before simplifying
// pencil contours. Shared endpoints stay fixed so branches still meet.
function smoothContour(chain:PenPoint[],{gray,width,height}:GrayImage) {
  const centres=chain.map(([x,y],i):PenPoint=>{
    if(!i||i===chain.length-1) return [x,y]
    let sum=0,dx=0,dy=0
    for(let row=Math.max(0,y-1);row<=Math.min(height-1,y+1);row++) {
      for(let col=Math.max(0,x-1);col<=Math.min(width-1,x+1);col++) {
        const weight=255-gray[row*width+col]
        sum+=weight;dx+=weight*(col-x);dy+=weight*(row-y)
      }
    }
    return sum?[x+dx/sum,y+dy/sum]:[x,y]
  })
  return centres.map((point,i):PenPoint=>{
    if(!i||i===centres.length-1) return point
    const a=centres[i-1],b=centres[i+1]
    return [(a[0]+2*point[0]+b[0])/4,(a[1]+2*point[1]+b[1])/4]
  })
}

export function traceImage(image:GrayImage,{threshold,clean,shade=false,simplifyDense=false,smooth=false,detail=false,preserve,labelLines=[]}:TraceOptions):TracePreview {
  const {width,height,gray}=image
  if(width<1||height<1||width>maxSide||height>maxSide||gray.length!==width*height) throw Error('Не удалось прочитать размеры рисунка.')
  const stride=width+2,mask=new Uint8Array(stride*(height+2)),pixels=new Int32Array(gray.length)
  const steps=[-stride,1-stride,1,1+stride,stride,stride-1,-1,-1-stride]
  const pitch=.58/Math.min(.36,115/width,68/height)
  const mean=shade?localMean(image,Math.max(2,Math.round(pitch*.8))):undefined
  const detailLimit=Math.min(246,threshold*1.4)
  const protectedPixels=preserve?new Uint8Array(mask.length):undefined
  let count=0
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=y*width+x,g=gray[i]
    const p=(y+1)*stride+x+1
    if(protectedPixels&&preserve?.[i])protectedPixels[p]=1
    if(g>threshold && !(mean && g<detailLimit && mean[i]-g>7)) continue
    mask[p]=1;pixels[count++]=p
  }
  if(count>gray.length*.78) throw Error('Почти весь фон попал в штрихи. Уменьшите порог или выберите рисунок на светлом фоне.')
  const live=skeleton(mask,pixels.subarray(0,count),stride,steps,clean,protectedPixels)
  const edges=new Uint8Array(mask.length),degree=new Uint8Array(mask.length)
  for(const p of live) {
    let bits=neighbourMask(mask,p,stride)
    // A diagonal next to an orthogonal link would trace the same corner twice.
    for(let d=1;d<8;d+=2) if(bits & ((1<<(d-1))|(1<<((d+1)%8)))) bits&=~(1<<d)
    edges[p]=bits;degree[p]=bitCount[bits]
  }
  const strokes:PenPoint[][]=[]
  const candidates:{line:PenPoint[];length:number;index:number;protected:boolean}[]=[]
  let vertices=0,outlineTotal=0,omittedEarlier=0
  const point=(p:number):PenPoint=>[p%stride-1,Math.floor(p/stride)-1]
  function trimCandidates() {
    candidates.sort((a,b)=>Number(b.protected)-Number(a.protected)||b.length-a.length||a.index-b.index)
    let kept=0
    vertices=0
    for(const item of candidates) {
      if(item.protected&&(kept===maxStrokes||vertices+item.line.length>maxVertices))
        throw Error('В рамках подписей слишком много линий. Уменьшите рамки или уберите лишний фон.')
      if(kept===maxStrokes)break
      if(vertices+item.line.length>maxVertices)continue
      candidates[kept++]=item;vertices+=item.line.length
    }
    candidates.length=kept
  }
  function record(points:PenPoint[],keep=false,merged=false) {
    const line=merged?points:simplify(points)
    vertices+=line.length
    if(!simplifyDense){
      if(strokes.length>=maxStrokes||vertices>maxVertices)throw Error('Слишком много мелких линий. Уменьшите порог или обрежьте исходник до нужной схемы.')
      strokes.push(line);return
    }
    let length=0
    for(let i=1;i<line.length;i++)length+=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1])
    candidates.push({line,length,index:outlineTotal++,protected:keep})
    if(!merged){
      if(detail||preserve&&!labelLines.length){
        if(candidates.length>=maxStrokes*8||vertices>maxVertices*4)mergeAndTrim()
      }else if(candidates.length>=maxStrokes*2||vertices>maxVertices*2)trimCandidates()
    }
  }
  function mergeAndTrim(){
    const trails=connectedTrails(candidates.map(c=>c.line))
    candidates.length=0;vertices=0;outlineTotal=0
    for(const trail of trails){
      const keep=!!protectedPixels&&trail.some(([x,y])=>protectedPixels[(Math.round(y)+1)*stride+Math.round(x)+1])
      record(trail,keep,true)
    }
    trimCandidates()
    omittedEarlier+=outlineTotal-candidates.length
    outlineTotal=candidates.length
  }
  function walk(start:number) {
    let p=start
    const chain=[point(p)]
    do {
      const d=31-Math.clz32(edges[p]&-edges[p])
      edges[p]&=~(1<<d);p+=steps[d];edges[p]&=~(1<<((d+4)%8));chain.push(point(p))
    } while(degree[p]===2 && edges[p])
    const keep=!!protectedPixels&&chain.some(([x,y])=>protectedPixels[(y+1)*stride+x+1])
    record((smooth||shade)&&!keep&&chain.length>3?smoothContour(chain,image):chain,keep)
  }
  for(const line of labelLines)record(line,true,true)
  for(const p of live) {
    if(!degree[p]) {const [x,y]=point(p);record([[x,y],[x+.25,y]],!!protectedPixels?.[p])}
    else if(degree[p]!==2) while(edges[p]) walk(p)
  }
  for(const p of live) if(edges[p]) walk(p) // A closed loop has no endpoints.
  if(simplifyDense){
    if(candidates.length>maxStrokes||vertices>maxVertices){
      if(detail||preserve&&!labelLines.length)mergeAndTrim()
      else trimCandidates()
    }
    candidates.sort((a,b)=>a.index-b.index)
    strokes.push(...candidates.map(item=>item.line))
  }
  const outlineCount=strokes.length
  if(mean) {
    const available=Math.min(maxStrokes-strokes.length,Math.floor((maxVertices-vertices)/2))
    for(const stroke of toneLines(image,mean,pitch,available)) strokes.push(stroke)
  }
  if(!strokes.length) throw Error('Штрихов не видно. Увеличьте порог или отключите удаление точек.')
  let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
  for(const line of strokes) for(const [x,y] of line) {
    minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y)
  }
  for(const line of strokes) for(const p of line) {
    p[0]=Math.round((p[0]+1-minX)*1000)/1000;p[1]=Math.round((p[1]+1-minY)*1000)/1000
  }
  const omitted=omittedEarlier+outlineTotal-outlineCount
  return {drawing:{source:'image',width:maxX-minX+2,height:maxY-minY+2,strokes},offset:[minX-1,minY-1],
    hatchCount:strokes.length-outlineCount,...(omitted>0?{omitted}:{})}
}
