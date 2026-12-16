const pen=window.PocherkPen
export const base={...pen.withFamily({forms:{},locked:[],seed:17},'round'),width:100,rhythm:55,flourish:55}
const clamp=(x,a,b)=>Math.round(Math.min(b,Math.max(a,x)))
function quantile(hist,q){
  let remaining=hist.reduce((a,b)=>a+b,0)*q
  for(let i=0;i<hist.length;i++)if((remaining-=hist[i])<=0)return i
  return hist.length-1
}
// Compare real and synthetic ink at the same resolution. Suppress long horizontal rules.
export function features(canvas,detail=false){
  const h=84,w=Math.max(1,Math.min(4096,Math.round(h*canvas.width/canvas.height)))
  const c=document.createElement('canvas');c.width=w;c.height=h
  const ctx=c.getContext('2d')
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(canvas,0,0,w,h)
  const data=ctx.getImageData(0,0,w,h).data,gray=new Uint8Array(w*h),hist=new Uint32Array(256)
  for(let i=0;i<gray.length;i++){
    const g=(data[4*i]+data[4*i+1]*2+data[4*i+2])/4
    hist[gray[i]=Math.floor(g)]++
  }
  const dark=quantile(hist,.024),light=quantile(hist,.7),threshold=dark+.44*(light-dark)
  const rows=new Uint16Array(h),cols=new Uint16Array(w),xs=[],ys=[]
  for(let y=0;y<h;y++){
    let count=0
    for(let x=0;x<w;x++)count+=Number(gray[y*w+x]<threshold)
    if(count>w*.53)continue
    for(let x=0;x<w;x++)if(gray[y*w+x]<threshold){xs.push(x);ys.push(y);rows[y]++;cols[x]++}
  }
  if(xs.length<40)throw Error('Слишком мало штрихов')
  const lo=quantile(rows,.14),hi=quantile(rows,.86),body=Math.max(1,hi-lo)
  const left=quantile(cols,.01),right=quantile(cols,.99)
  if(right-left<10||body<4)throw Error('Выделите целую строку')
  // The sharpest projection has many coinciding long, near-vertical strokes.
  let best=-1,angle=0
  const bins=new Uint16Array(w+2*h)
  for(let a=-30;a<=44;a+=2){
    const slope=Math.tan(a*Math.PI/180)
    bins.fill(0)
    for(let i=0;i<xs.length;i++)bins[h+Math.round(xs[i]+ys[i]*slope)]++
    let s=0
    for(let i=1;i<bins.length;i++)s+=(bins[i]+bins[i-1])**2
    if(s>best){angle=a;best=s}
  }
  let gaps=0,bridges=0
  for(let i=left;i<=right;i++){
    if(!cols[i])gaps++
    else if(cols[i]<.23*body)bridges++
  }
  const spread=(quantile(rows,.97)-quantile(rows,.03))/body
  const result={angle,aspect:(right-left)/body,gaps:gaps/(right-left+1),bridges:bridges/(right-left+1),spread,body,lo,hi}
  if(detail){
    // Mean width of a contiguous run of ink, weighted by its width.
    // Large spaces between words shouldn't count as many detached letters.
    let run=0,squared=0
    for(let i=left;i<=right;i++){
      if(cols[i])run++
      else{squared+=run*run;run=0}
    }
    result.continuity=(squared+run*run)/(body*Math.max(1,right-left+1-gaps))
    // Reward continuous runs within the body of letters. A projection alone
    // can align unrelated strokes across words or across adjacent lines.
    const mask=new Uint8Array(w*h)
    for(let i=0;i<xs.length;i++)mask[ys[i]*w+xs[i]]=1
    const step=Math.max(2,Math.round(body*.25))
    let longest=0
    for(let a=-30;a<=44;a+=2){
      const slope=Math.tan(a*Math.PI/180)
      const d1=step*w-Math.round(step*slope),d2=2*step*w-Math.round(2*step*slope),d3=3*step*w-Math.round(3*step*slope)
      let count=0
      for(let i=0;i<xs.length;i++){
        if(ys[i]<lo-step||ys[i]>hi-2*step||xs[i]<3*step||xs[i]>=w-3*step)continue
        const j=ys[i]*w+xs[i]
        if(mask[j+d1]&&mask[j+d2])count+=mask[j+d3]?3:1
      }
      const score=count*Math.cos(a*Math.PI/180)**.5
      if(score>longest){longest=score;result.runAngle=a}
    }
    result.angle=clamp(((result.runAngle??angle)+angle)/2,-30,44)
    // A relative ink map preserves ascenders and descenders along the line.
    const bands=new Float32Array(72*6)
    for(let i=0;i<xs.length;i++){
      const x=clamp((xs[i]-left)*71/(right-left),0,71)
      const y=clamp(1+3*(ys[i]-lo)/body,0,5)
      bands[x*6+y]+=72/xs.length
    }
    result.bands=bands
    if(detail==='photo'){
      // Integral columns across eight vertical zones, including the space
      // above the body (bars on т) and below the baseline (tails on р).
      const ink=new Uint32Array((right-left+2)*8)
      for(let i=0;i<xs.length;i++){
        if(xs[i]<left||xs[i]>right)continue
        const row=clamp(1.5+4*(ys[i]-lo)/body,0,7)
        ink[8*(xs[i]-left+1)+row]++
      }
      for(let i=8;i<ink.length;i++)ink[i]+=ink[i-8]
      result.ink=ink
      Object.assign(result,shape(mask,w,h,rows,cols,left,right,lo,hi,body,xs.length))
    }
  }
  return result
}
export function synth(text,hand,detail=false){
  const {page}=pen.render(text,hand)
  const canvas=document.createElement('canvas')
  canvas.width=Math.ceil(page.viewBox.baseVal.width);canvas.height=77
  const ctx=canvas.getContext('2d')
  ctx.lineWidth=1.7;ctx.lineJoin=ctx.lineCap='round'
  for(const path of page.querySelectorAll('path')){
    const transform=path.parentNode.transform.baseVal.consolidate()
    if(transform)ctx.setTransform(transform.matrix)
    else ctx.resetTransform()
    ctx.stroke(new Path2D(path.getAttribute('d')))
  }
  return features(canvas,detail)
}
export function distance(a,b){
  // Banded dynamic time warping allows a letter to be wider in one sample.
  let prev=new Float64Array(73).fill(Infinity),next=prev.slice()
  prev[0]=0
  for(let i=1;i<=72;i++){
    next.fill(Infinity)
    for(let j=Math.max(1,i-6);j<=Math.min(72,i+6);j++){
      let cost=0
      for(let k=0;k<6;k++)cost+=Math.abs(a[6*(i-1)+k]-b[6*(j-1)+k])
      next[j]=cost+Math.min(prev[j-1],prev[j]+.18,next[j-1]+.18)
    }
    const temp=prev;prev=next;next=temp
  }
  return prev[72]/72
}
// Holes surrounded by ink, relative top/bottom extent and variation in
// stem intervals are independent of the original camera resolution.
function shape(mask,w,h,rows,cols,left,right,lo,hi,body,total){
  const stack=new Int32Array(w*h)
  let loops=0,area=0
  for(let i=0;i<mask.length;i++){
    if(mask[i])continue
    let open=false,n=1,count=0
    mask[i]=2;stack[0]=i
    while(n){
      const p=stack[--n]
      count++
      if(p%w===0||p%w===w-1||p<w||p>=mask.length-w)open=true
      if(mask[p-1]===0){mask[p-1]=2;stack[n++]=p-1}
      if(mask[p+1]===0){mask[p+1]=2;stack[n++]=p+1}
      if(mask[p-w]===0){mask[p-w]=2;stack[n++]=p-w}
      if(mask[p+w]===0){mask[p+w]=2;stack[n++]=p+w}
    }
    if(!open&&count>.012*body**2&&count<body**2){loops++;area+=count}
  }
  const gaps=[],steps=[]
  let last=left,gap=0,peak=false
  for(let x=left;x<=right;x++){
    if(!cols[x])gap++
    else if(gap){if(gap>.18*body)gaps.push(gap/body);gap=0}
    if(!peak&&cols[x]>.48*body){
      if(x-last>.16*body&&x-last<1.5*body)steps.push((x-last)/body)
      last=x;peak=true
    }else if(cols[x]<.32*body)peak=false
  }
  const pitch=median(steps)||.55
  return {loops:loops*body/(right-left),eye:area/total,top:(lo-quantile(rows,.02))/body,
    bottom:(quantile(rows,.98)-hi)/body,pitch,beat:median(steps.map(x=>Math.abs(x-pitch)))/pitch,
    space:median(gaps)}
}
const median=a=>a.length?a.slice().sort((x,y)=>x-y)[a.length>>1]:0
const center=a=>a.length===2?(a[0]+a[1])/2:median(a)
const tick=()=>new Promise(resolve=>setTimeout(resolve,0))
const radians=Math.PI/180

function mismatch(a,b,known){
  const delta=k=>Math.abs(a[k]-b[k])
  return (known?distance(a.bands,b.bands)+2.1*Math.abs(Math.log(b.aspect/a.aspect)):0)+
    .03*delta('angle')+.22*Math.abs(Math.log(b.continuity/a.continuity))+
    2.2*delta('gaps')+.5*delta('bridges')+.72*delta('loops')+.28*delta('eye')+
    .53*(delta('top')+delta('bottom'))+.9*delta('pitch')+.28*delta('beat')+.28*delta('space')
}

// For a transcribed line, compare the distribution of ink around the
// target letters. A small shift and a width change absorb imperfect alignment.
// Use the same set of windows for all candidates, including the incumbent.
function patch(ink,mid,width){
  const last=ink.length/8-1
  const cells=new Float32Array(8*8)
  let norm=0
  for(let i=0;i<8;i++){
    const left=clamp((mid+(i/8-.5)*width)*last,0,last)
    const right=clamp((mid+((i+1)/8-.5)*width)*last,0,last)
    for(let row=0;row<8;row++){
      const n=ink[8*right+row]-ink[8*left+row]
      cells[i*8+row]=n
      norm+=n*n
    }
  }
  const magnitude=Math.sqrt(norm)
  if(magnitude)for(let i=0;i<cells.length;i++)cells[i]/=magnitude
  return cells
}
function localError(ref,candidate,windows){
  const errors=windows.map(([mid,width])=>{
    const tile=patch(candidate,mid,width)
    let best=1
    for(const shift of [0,-.18,.18,-.36,.36]){
      for(const scale of [.82,1,1.18]){
        const observed=patch(ref,mid+shift*width,width*scale)
        let loss=1+.1*Math.abs(shift)
        for(let i=0;i<tile.length;i++)loss-=tile[i]*observed[i]
        best=Math.min(best,loss)
      }
    }
    return best
  })
  return errors.reduce((sum,x)=>sum+x,0)/errors.length
}

// Fit the same editable profile across all lines. Do not align unrelated
// words if the writer supplied a photo without a transcription.
/** @param {(percent:number)=>void} onProgress */
export async function matchPhoto(lines,signal,onProgress=()=>{}){
  const refs=lines.map(({canvas,text},i)=>{
    const a=features(canvas,'photo'),known=!!text.trim()
    const sample=known?text.trim().normalize('NFC'):['пишу четыре строчки','читаю про путешествие','поля моей тетради'][i%3]
    const typical=synth(sample,base,'photo')
    return {a,known,sample,ratio:known?a.aspect/typical.aspect:a.pitch/typical.pitch}
  })
  // A short caption or a tilted outlier should not dominate several complete lines.
  const slope=center(refs.map(r=>r.a.angle))
  const weights=refs.map(({a,known})=>Math.max(.22,Math.min(1,a.aspect/14))*
    (known?1.35:1)/(1+Math.pow((a.angle-slope)/15,2)))
  const weighted=values=>values.reduce((sum,v,i)=>sum+v*weights[i],0)/weights.reduce((a,b)=>a+b,0)
  const stable=values=>.6*center(values)+.4*weighted(values)
  const avg=k=>stable(refs.map(r=>r.a[k]))
  const angle=Math.round(avg('angle')),ratio=stable(refs.map(r=>r.ratio))
  const joins=clamp(113-270*avg('gaps')+10*Math.min(1,avg('continuity')/5),12,100)
  const rhythm=clamp(18+85*avg('beat')+22*(avg('spread')-1.5),18,88)
  const spacing=clamp(2+74*avg('gaps')+6*avg('space'),2,42)
  const families=['round','mixed','swift','tall','angular','print']
  const results=[]
  const score=h=>{
    const errors=refs.map(({a,sample,known})=>mismatch(a,synth(sample,h,'photo'),known))
    return stable(errors)
  }
  for(const family of families){
    signal?.throwIfAborted()
    const seed={...base,family,rhythm,joins,roughness:clamp(.65*rhythm,10,55),flourish:clamp(54+70*avg('bridges'),30,92),spacing,slant:0}
    const native=center(refs.map(r=>synth(r.sample,seed,true).angle))
    const tilt=Math.atan(Math.tan(angle*radians)-Math.tan(native*radians))/radians
    let best={cost:Infinity}
    for(const off of [-9,0,10]){
      const hand={...seed,spacing:clamp(spacing+off,0,60),slant:clamp(tilt,-32,30),width:clamp(100*ratio-(spacing+off-15)*.8,45,120)}
      const cost=score(hand)
      if(cost<best.cost)best={hand,cost}
    }
    results.push(best);onProgress(results.length*6);await tick()
  }
  const finalists=results.sort((a,b)=>a.cost-b.cost).slice(0,3)
  for(const [i,result] of finalists.entries()){
    const doubts=[]
    const tryHand=hand=>{
      const cost=score(hand)
      if(cost<result.cost){result.hand=hand;result.cost=cost}
    }
    function refine(){
      const h=result.hand
      for(const d of [-1,1]){
        tryHand({...h,slant:clamp(h.slant+d*6,-32,30)})
        tryHand({...h,width:clamp(h.width+d*11,45,120)})
        tryHand({...h,joins:clamp(h.joins+d*22,0,100)})
      }
    }
    refine()
    for(const connection of ['flat','wave','arch']){
      signal?.throwIfAborted()
      tryHand({...result.hand,connection})
      await tick()
    }
    const text=refs.filter(r=>r.known).map(r=>r.sample).join('')
    const priority=c=>'тпрч'.includes(c)?1:0
    const chars=[...new Set(text||'тпрчаоеин')].filter(c=>pen.library[c]&&/^[а-яёa-z]$/iu.test(c))
      .sort((a,b)=>priority(b)-priority(a)||text.split(b).length-text.split(a).length).slice(0,i?5:16)
      // Reserve places for the target letters, then settle neighbors first
      // so their widths do not shift the windows during the local pass.
      .sort((a,b)=>priority(a)-priority(b))
    for(const [j,c] of chars.entries()){
      signal?.throwIfAborted()
      const h=result.hand
      // When captions exist only compare a glyph on lines containing it.
      const targets=refs.filter(r=>r.known&&r.sample.includes(c))
      const cost=hand=>{
        if(!targets.length)return score(hand)
        const losses=targets.map(({a,sample})=>{
          const b=synth(sample,hand,'photo')
          const global=mismatch(a,b,true)
          if(!priority(c))return global
          const writer=pen.writer(sample,hand)
          const {stops}=writer.take(0,Infinity)
          const length=stops.at(-1)
          const windows=writer.chars.flatMap((letter,k)=>letter===c?
            [[(stops[k]+stops[k+1])/(2*length),(stops[k+1]-stops[k])/length]]:[])
          return global+4*localError(a.ink,b.ink,windows)
        })
        return center(losses)
      }
      const variants=pen.library[c],basis=pen.baseForm(h.family,c)
      let best=cost(h)
      const ranked=[{index:basis,loss:best}]
      for(let k=0;k<variants.length;k++)if(k!==basis){
        if(k%4===0){await tick();signal?.throwIfAborted()}
        const trial={...h,forms:{...h.forms,[c]:[k]}}
        // With weak evidence for a different entry, keep the family's
        // printed/cursive character. Strong local evidence can override it.
        const switchesEntry=!!variants[basis].entry!==!!variants[k].entry
        const loss=cost(trial)+(targets.length&&switchesEntry ? .16 : 0)
        ranked.push({index:k,loss})
        if(loss<best){result.hand=trial;best=loss}
      }
      if(targets.length&&ranked.length>1){
        ranked.sort((a,b)=>a.loss-b.loss)
        const gap=ranked[1].loss-ranked[0].loss
        // A relative margin is a ranking heuristic, not a probability.
        const margin=gap/Math.max(.1,ranked[0].loss)
        if(margin<.12)doubts.push({letter:c,margin,choices:ranked.slice(0,2).map(r=>r.index)})
      }
      onProgress(Math.round(36+21*(i+(j+1)/chars.length)))
      await tick()
    }
    result.doubts=doubts.sort((a,b)=>a.margin-b.margin).slice(0,5)
    result.cost=score(result.hand)
    refine()
  }
  signal?.throwIfAborted()
  // Transfer the slant to unfamiliar letters. A fit on the supplied
  // strings alone confounds a particular allograph with pen inclination.
  const hands=finalists.sort((a,b)=>a.cost-b.cost).map(r=>r.hand)
  for(const [i,hand] of hands.entries()){
    let best=Infinity
    for(const delta of [0,-4,4,-8,8,-12,12]){
      const variant={...hand,slant:clamp(hand.slant+delta,-32,30)}
      const observed=synth('линии и петли пера',variant,true).angle
      const other=synth('время писать слова',variant,true).angle
      const loss=Math.abs(observed-angle)+Math.abs(other-angle)+.17*Math.abs(delta)
      if(loss<best){best=loss;hands[i]=variant}
    }
    await tick()
    signal?.throwIfAborted()
  }
  return {angle,hands,doubts:finalists.map(r=>r.doubts)}
}
// Projection deskew and line segmentation. Light gradients are removed in
// overlapping neighbourhoods before projecting. Never persist the bitmap.
export function photoLines(image){
  const k=Math.min(1,1800/Math.max(image.width,image.height))
  const w=Math.round(image.width*k),h=Math.round(image.height*k)
  if(w<100||h<25)throw Error('Снимок слишком маленький')
  const c=document.createElement('canvas');c.width=w;c.height=h
  const ctx=c.getContext('2d',{willReadFrequently:true})
  ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(image,0,0,w,h)
  const pixels=ctx.getImageData(0,0,w,h),data=pixels.data
  const stride=w+1,sum=new Uint32Array(stride*(h+1))
  for(let y=0;y<h;y++){
    let row=0
    for(let x=0;x<w;x++){
      const i=(y*w+x)*4
      row+=data[i]=Math.round((data[i]+2*data[i+1]+data[i+2])/4)
      sum[(y+1)*stride+x+1]=sum[y*stride+x+1]+row
    }
  }
  const xs=[],ys=[]
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4,x1=Math.max(0,x-22),x2=Math.min(w,x+23),y1=Math.max(0,y-22),y2=Math.min(h,y+23)
    const bg=(sum[y2*stride+x2]-sum[y1*stride+x2]-sum[y2*stride+x1]+sum[y1*stride+x1])/((x2-x1)*(y2-y1))
    const ink=bg-data[i]
    data[i]=data[i+1]=data[i+2]=255-Math.max(0,ink-18)*2.6
    if(ink>38&&x>.025*w&&x<.975*w){xs.push(x-w/2);ys.push(y)}
  }
  if(xs.length<150)throw Error('Слишком мало штрихов. Попробуйте снять ближе.')
  ctx.putImageData(pixels,0,0)
  let best=-1,tilt=0,profile
  for(let a=-6;a<=6;a+=.5){
    const bins=new Uint16Array(h),slope=Math.tan(a*radians)
    for(let i=0;i<xs.length;i++)bins[Math.round(ys[i]+slope*xs[i])]++
    let score=0
    for(let y=1;y<h-1;y++)score+=Math.min(1.5*w,bins[y-1]+bins[y]+bins[y+1])**2
    if(score>best){best=score;tilt=slope;profile=bins}
  }
  const aligned=document.createElement('canvas');aligned.width=w;aligned.height=h
  const a=aligned.getContext('2d')
  a.fillStyle='white';a.fillRect(0,0,w,h);a.transform(1,tilt,0,1,0,-tilt*w/2);a.drawImage(c,0,0)
  const smooth=profile.map((_,i)=>profile.slice(Math.max(0,i-3),i+4).reduce((n,b)=>n+(b>w*.5?0:b),0)/7)
  const peak=Array.from(smooth).sort((a,b)=>b-a)[Math.floor(h*.06)]
  const threshold=Math.max(w*.012,peak*.36)
  const spans=[]
  for(let y=0;y<h;y++)if(smooth[y]>=threshold){
    const start=y
    while(y<h&&smooth[y]>=threshold)y++
    // Dense lines often touch through descenders. Look for a local valley
    // flanked by substantial ink on both sides before splitting a tall band.
    let from=start
    for(let m=start+14;m<y-14;m++){
      if(smooth[m]>.66*peak||smooth[m]>smooth[m-1]||smooth[m]>=smooth[m+1])continue
      if(Math.max(...smooth.slice(from,m))<smooth[m]*1.62||Math.max(...smooth.slice(m+1,m+20))<smooth[m]*1.62)continue
      spans.push([from,m]);from=m;m+=13
    }
    if(y-from>=7)spans.push([from,y])
  }
  const typical=median(spans.map(([u,v])=>v-u))
  const lines=spans.filter(([u,v])=>v-u>.46*typical&&v-u<2.1*typical)
  return lines.slice(0,30).map(([u,v],index)=>{
    // Keep overbars and descenders, stopping halfway to the adjacent body.
    const pad=Math.round((v-u)*.58)
    const top=Math.max(0,u-pad,index?Math.round((u+lines[index-1][1])/2):0)
    const bottom=Math.min(h,v+pad,index+1<lines.length?Math.round((v+lines[index+1][0])/2):h)
    const canvas=document.createElement('canvas')
    canvas.width=w;canvas.height=bottom-top
    const g=canvas.getContext('2d')
    g.drawImage(aligned,0,-top)
    return canvas
  })
}
