// Regions in a 770 px wide page. Each second line is held out until rendering.
export const samples=[
  [1,[122,114,211,46,'Зачастую под словом'],[121,162,364,44,'знания, которые помогут нам']],
  [2,[21,54,360,48,'Открытие ученого не всегда'],[232,102,181,46,'вот проблема,']],
  [12,[38,81,340,43,'Я вслед за автором'],[117,148,362,43,'Как надо ненавидеть']],
  [5,[53,9,339,43,'Комментарий к проблеме'],[42,84,357,41,'не может не задумываться']],
  [3,[70,0,389,36,'О поэзии Сергея Есенина'],[56,116,402,35,'рождения Сергея Есенина']],
  [10,[17,20,344,62,'О месте иностранных'],[9,118,285,56,'вот проблема,']],
  [0,[40,8,423,48,'Что главнее в жизни'],[87,135,230,40,'над которой']],
  [13,[5,20,327,56,'О силе доброго слова'],[96,107,370,50,'- вот главный вопрос,']],
  [4,[38,5,383,38,'Крик - это проявление'],[6,106,426,39,'свои проблемы с помощью крика.']],
  [7,[19,7,315,44,'Таким образом, ревность,'],[22,55,288,43,'веках, согласно словам']],
  [11,[17,7,233,43,'Что означает слово'],[6,49,309,40,'Устарело ли это понятие?']],
  [6,[95,36,295,76,'Кого мы называем'],[93,143,444,74,'Автор, размышляя о доброте']]
]
const pen=window.PocherkPen
export const base={...pen.withFamily({forms:{},locked:[],seed:17},'round'),width:100,rhythm:55,flourish:55}
const clamp=(x,a,b)=>Math.round(Math.min(b,Math.max(a,x)))
export function crop(img,[x,y,w,h]){
  const canvas=document.createElement('canvas'),k=img.naturalWidth/770
  canvas.width=Math.round(w*k);canvas.height=Math.round(h*k)
  canvas.getContext('2d').drawImage(img,Math.round(x*k),Math.round(y*k),canvas.width,canvas.height,0,0,canvas.width,canvas.height)
  return canvas
}
function quantile(hist,q){
  let remaining=hist.reduce((a,b)=>a+b,0)*q
  for(let i=0;i<hist.length;i++)if((remaining-=hist[i])<=0)return i
  return hist.length-1
}
// Compare real and synthetic ink at the same resolution. Suppress long horizontal rules.
export function features(canvas,detail=false){
  const h=84,w=Math.round(h*canvas.width/canvas.height)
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
export function fit(canvas,text){
  const ref=features(canvas)
  const slant=clamp(ref.angle,-8,22)
  const joins=clamp(112-215*ref.gaps,8,100)
  const rhythm=clamp(47+80*(ref.spread-1.64),23,97)
  const common={...base,slant,joins,rhythm,roughness:clamp(rhythm*.8,15,78),flourish:clamp(30+.6*joins,15,95)}
  const loss=m=>3*Math.abs(Math.log(m.aspect/ref.aspect))+.014*Math.abs(m.angle-ref.angle)+
    2*Math.abs(m.gaps-ref.gaps)+.75*Math.abs(m.bridges-ref.bridges)+.52*Math.abs(m.spread-ref.spread)
  let lowest=Infinity,best
  for(const family of ['round','angular','print']){
    const hand={...common,family}
    const initial=synth(text,hand)
    for(const spacing of [3,14,30,52]){
      const width=clamp(100*ref.aspect/initial.aspect-(spacing-15)*.85,80,120)
      const candidate={...hand,spacing,width}
      const score=loss(synth(text,candidate))+.004*Math.abs(spacing-15)+
        (family==='print' ? .32*joins/100 : 0)
      if(score<lowest){lowest=score;best=candidate}
    }
  }
  return {hand:best,angle:ref.angle}
}

const {extra,semi,quick,tall,latin,book}=window.PocherkStyles
export {semi}
export const newForms=char=>[semi[char],quick[char]].filter(Boolean)
function distance(a,b){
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
export function mixedFit(canvas,text,expanded=false,compact=false){
  const ref=features(canvas,true)
  const ordinary=synth(text,base,true)
  const proportion=ref.aspect/ordinary.aspect
  // A neighbouring line can inflate the measured height. Bound the target
  // and give tall loops priority only for very dense, connected samples.
  const narrow=compact&&proportion<.65&&ref.gaps<.16
  const target=compact?Math.max(ref.aspect,.35*ordinary.aspect):ref.aspect
  const joins=clamp(115-245*ref.gaps,30,99)
  const rhythm=clamp(42+60*(ref.spread-1.62),30,82)
  let hand=base,best=Infinity
  function evaluate(candidate,m=synth(text,candidate,true)){
    const gapWeight=expanded?2.2:1.4
    const score=distance(ref.bands,m.bands)+.03*Math.abs(m.angle-ref.angle)+
      (expanded?.32*Math.abs(Math.log(m.continuity/ref.continuity)):0)+
      (compact?2.2:1.6)*Math.abs(Math.log(m.aspect/target))+gapWeight*Math.abs(m.gaps-ref.gaps)+
      (narrow&&!candidate.tall ? .32 : 0)+
      .45*Math.abs(m.spread-ref.spread)+.55*Math.abs(m.bridges-ref.bridges)
    if(score<best){hand=candidate;best=score}
    return m
  }
  evaluate(base,ordinary)
  // The native shapes already lean. Measure their rendered lean before
  // applying shear; the studio slider limits do not apply to these trials.
  // Keep print shapes as individual candidates. A print-only starting
  // alphabet makes all unseen letters look typeset on the control line.
  const families=expanded?['round','angular','quick','semi']:['round','angular','print']
  if(compact)families.push('tall')
  for(const family of families){
    const h={...base,family,rhythm,joins,roughness:clamp(.66*rhythm,18,52),flourish:78}
    if(family==='semi')Object.assign(h,{family:'round',semi:true,personalForms:semi})
    if(family==='quick')Object.assign(h,{family:'round',quick:true,personalForms:{...extra,...quick}})
    if(family==='tall')Object.assign(h,{family:'round',tall:true,personalForms:tall})
    if(compact&&h.personalForms){
      h.family=h.tall?'tall':h.semi?'mixed':'swift'
      h.personalForms={...h.personalForms,...(h.semi?book:latin)}
    }
    const native=synth(text,{...h,slant:0},true).angle
    const tilt=Math.atan(Math.tan(ref.angle*Math.PI/180)-Math.tan(native*Math.PI/180))*180/Math.PI
    for(const shift of [-6,0,6]){
      const slant=clamp(tilt+shift,-36,30)
      const initial=synth(text,{...h,slant})
      for(const spacing of compact?[3,10,18,28]:[6,16,28]){
        const width=clamp(100*target/initial.aspect-(spacing-15)*.8,compact?45:80,120)
        evaluate({...h,slant,width,spacing})
      }
    }
  }
  const letters=[...new Set(text)].filter(c=>pen.library[c]?.length>1)
  for(const c of letters){
    const current=hand
    const personalForms={...current.personalForms}
    delete personalForms[c]
    const count=compact?pen.library[c].length:pen.originalCount[c]
    for(let i=0;i<count;i++){
      if(pen.library[c][i]===current.personalForms?.[c])continue
      if(!current.personalForms?.[c]&&i===pen.baseForm(current.family,c))continue
      evaluate({...current,personalForms,forms:{...current.forms,[c]:[i]}})
    }
    if(compact)continue
    if(extra[c])evaluate({...current,personalForms:{...current.personalForms,[c]:extra[c]}})
    if(expanded)for(const glyph of newForms(c)){
      if(glyph!==current.personalForms?.[c])evaluate({...current,personalForms:{...personalForms,[c]:glyph}})
    }
  }
  if(compact){
    // Refit after selecting the actual bowls and loops, which have their
    // own advances. Keep gaps independent of the horizontal letter scale.
    const picked=hand
    for(const step of [-12,-6,0,6,12]){
      for(const offset of [-6,0,6]){
        evaluate({...picked,width:clamp(picked.width+step,45,120),spacing:clamp(picked.spacing+offset,2,38)})
      }
    }
  }
  // Estimate a transferable slant on a fixed phrase as well. Otherwise
  // changing a single letter can dominate the angle of a short line.
  const selected=hand
  let error=Infinity
  for(const shift of [0,-4,4,-8,8,-12,12]){
    const variant={...selected,slant:clamp(selected.slant+shift,-36,30)}
    const typical=synth('линии и петли пера',variant,true).angle
    const observed=synth(text,variant,true).angle
    const cost=Math.abs(typical-ref.angle)+.45*Math.abs(observed-ref.angle)+.12*Math.abs(shift)
    if(cost<error){hand=variant;error=cost}
  }
  return {hand,angle:ref.angle}
}
export const expandedFit=(canvas,text)=>mixedFit(canvas,text,true)
export const compactFit=(canvas,text)=>mixedFit(canvas,text,true,true)
