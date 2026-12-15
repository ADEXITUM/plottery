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

// Experimental forms exist in this page only. Use different entry / exit
// heights so the pen safely recomputes neighbour intersections and lifts.
function joined(w,from,to,curve,...marks){
  return {w,entry:[0,from,1,-.5],exit:[w,to,1,-.5],strokes:['M0 '+from+' '+curve,...marks]}
}
const extra={
  т:joined(26,-6,-3,'Q3 -10 6 -19 L4 -2 C9 -24 16 -25 13 -12 L11 -1 C14 -16 25 -29 21 -12 Q16 5 26 -3','M6 -24 Q15 -26 24 -24'),
  н:joined(23,-3,-8,'Q5 -11 6 -20 L3 0 Q4 -11 10 -10 Q18 -8 18 -19 L15 -4 Q14 5 23 -8'),
  д:joined(23,-7,-3,'C5 -22 21 -25 16 -13 C12 1 1 5 3 -7 Q5 -19 18 -19 L15 6 C13 20 1 11 9 6 Q16 1 23 -3'),
  в:joined(20,-3,-7,'C4 -9 17 -35 10 -31 C6 -29 4 -5 6 -2 C12 6 22 -16 13 -14 Q5 -14 7 -4 Q10 4 20 -7'),
  м:joined(29,-3,-7,'Q4 -1 8 -19 L12 -1 L24 -20 L22 -4 Q22 3 29 -7'),
  о:joined(19,-7,-11,'C5 -22 20 -24 15 -9 C11 3 0 4 3 -7 Q6 -17 13 -18 Q11 -9 19 -11'),
  п:joined(21,-5,-3,'Q5 -14 6 -20 L4 -1 Q8 -20 15 -19 C23 -18 9 6 21 -3'),
  и:joined(22,-8,-4,'L6 -19 Q0 1 6 -1 Q12 -3 18 -19 L15 -6 Q13 3 22 -4')
}
// A compact hand with open strokes and selective joins. These are independent
// outlines, so the ascenders, bowls and terminals can change together.
const free=(w,...strokes)=>({w,strokes})
const dots=['M7 -24 l.5 -1','M13 -25 l.5 -1']
const semiE=joined(18,-8,-5,'Q19 -11 13 -18 C7 -24 -2 -5 6 -2 Q12 1 18 -5')
const semiI=joined(21,-6,-4,'L4 -18 Q1 -1 6 -2 Q12 -4 16 -19 Q13 3 21 -4')
export const semi={
  а:free(19,'M14 -16 C7 -25 -3 -3 5 -1 Q11 0 15 -16 Q13 -1 18 -2'),
  б:free(19,'M18 -29 C13 -25 2 -29 3 -9 C4 4 16 0 16 -10 Q16 -21 4 -13'),
  в:free(17,'M4 -1 Q2 -21 9 -21 C17 -21 13 -12 5 -10 C21 -15 17 1 4 -1'),
  г:joined(16,-11,-4,'Q6 -21 11 -18 C16 -15 -5 6 16 -4'),
  д:free(19,'M15 -16 Q9 -21 4 -13 C-3 2 11 6 15 -15 L14 5 Q12 17 3 9'),
  е:semiE,ё:{...semiE,strokes:[...semiE.strokes,...dots]},
  ж:free(26,'M2 -18 Q15 -9 1 -1','M14 -20 Q11 -9 13 -1','M23 -19 Q20 -10 13 -10 Q19 -12 25 0'),
  з:free(17,'M3 -16 C12 -24 20 -14 7 -10 C21 -11 15 5 2 -2'),
  и:semiI,й:{...semiI,strokes:[...semiI.strokes,'M7 -25 Q10 -20 15 -26']},
  к:free(17,'M4 -19 L3 -1','M16 -19 Q11 -10 4 -9 Q10 -11 16 0'),
  л:joined(20,-3,-4,'Q5 1 10 -18 Q12 -20 13 -11 Q15 2 20 -4'),
  м:free(24,'M1 -1 Q6 -10 6 -18 L11 -4 Q16 -11 19 -19 L22 -1'),
  н:free(19,'M4 -19 L3 -1 L4 -9 Q13 -9 16 -13','M16 -20 Q13 -2 17 -1'),
  о:joined(17,-8,-10,'Q1 -20 10 -18 C18 -16 13 1 5 -1 C-3 -3 5 -21 11 -17 Q12 -10 17 -10'),
  п:free(19,'M3 -1 L4 -17 Q11 -21 15 -18 L16 -1'),
  р:free(19,'M4 -17 L2 9','M4 -12 C9 -23 18 -20 15 -10 Q12 2 4 -3'),
  с:joined(17,-9,-5,'Q6 -20 13 -17 C5 -22 -5 8 17 -5'),
  т:free(20,'M1 -17 Q9 -20 19 -18','M10 -18 Q8 -5 10 -1'),
  у:free(19,'M3 -18 Q4 1 11 -4 L16 -18 Q15 4 7 9 Q4 12 1 9'),
  ф:free(24,'M13 -27 L11 9','M11 -13 C3 -26 -5 -2 10 -4 C20 -1 28 -22 13 -15'),
  х:free(18,'M3 -18 L15 -1','M16 -19 Q5 -8 2 0'),
  ц:free(21,'M3 -19 Q1 -3 5 -2 Q14 -1 15 -19 L15 -2 Q22 -7 18 6'),
  ч:free(18,'M3 -19 Q1 -4 14 -12','M15 -19 L14 0'),
  ш:free(27,'M3 -19 Q1 0 6 -2 Q12 0 13 -18 Q11 0 17 -2 Q23 -2 24 -19'),
  щ:free(30,'M3 -19 Q1 0 6 -2 Q12 0 13 -18 Q11 0 17 -2 Q23 -2 24 -19 L24 -2 Q31 -6 27 6'),
  ъ:free(21,'M1 -15 L2 -18 L8 -19 L7 -1 C22 -1 22 -14 8 -10'),
  ы:free(23,'M4 -19 L3 -2 C15 0 17 -12 4 -10','M20 -19 L19 -1'),
  ь:free(16,'M4 -19 Q2 -8 3 -1 C17 -2 17 -13 4 -10'),
  э:free(18,'M2 -16 C18 -26 21 1 2 -2','M6 -9 L14 -10'),
  ю:free(25,'M4 -19 L3 -1','M3 -10 L11 -10','M19 -19 C10 -19 8 -1 15 -1 C23 -1 26 -18 18 -19'),
  я:free(18,'M15 -1 L15 -18 C1 -21 -2 -6 14 -9','M11 -9 L2 -1')
}
const quick={
  а:joined(20,-10,-5,'C6 -20 14 -21 14 -16 C6 -21 -1 0 6 -1 Q12 -3 15 -18 Q11 6 20 -5'),
  е:joined(17,-5,-7,'Q17 -12 11 -18 Q6 -21 3 -10 C1 -1 9 2 17 -7'),
  к:joined(20,-4,-3,'L6 -19 L4 -1 Q6 -9 9 -10 Q15 -13 17 -20 Q15 -12 9 -10 Q14 -10 16 -4 Q18 -1 20 -3'),
  л:joined(22,-6,-3,'Q4 3 8 -11 L13 -20 L15 -4 Q17 1 22 -3'),
  н:joined(21,-8,-3,'L5 -18 L3 -2 L5 -11 Q15 -7 16 -19 L15 -5 Q15 0 21 -3'),
  р:joined(20,-4,-7,'L6 -19 L2 11 L5 -10 C17 -31 23 -8 11 -4 Q7 -3 6 -7 Q10 1 20 -7'),
  с:joined(16,-9,-3,'Q12 -24 14 -16 C5 -23 -5 5 16 -3'),
  т:joined(25,-4,-6,'Q4 -7 6 -19 L4 -3 L12 -19 L12 -2 L20 -19 Q16 4 25 -6'),
  у:joined(21,-7,-6,'L5 -19 C1 -3 5 3 12 -9 L17 -18 C14 15 0 15 5 6 Q9 1 21 -6')
}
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
export function mixedFit(canvas,text,expanded=false){
  const ref=features(canvas,true)
  const joins=clamp(115-245*ref.gaps,30,99)
  const rhythm=clamp(42+60*(ref.spread-1.62),30,82)
  let hand=base,best=Infinity
  function evaluate(candidate){
    const m=synth(text,candidate,true)
    const gapWeight=expanded?2.2:1.4
    const score=distance(ref.bands,m.bands)+.03*Math.abs(m.angle-ref.angle)+
      (expanded?.32*Math.abs(Math.log(m.continuity/ref.continuity)):0)+
      1.6*Math.abs(Math.log(m.aspect/ref.aspect))+gapWeight*Math.abs(m.gaps-ref.gaps)+
      .45*Math.abs(m.spread-ref.spread)+.55*Math.abs(m.bridges-ref.bridges)
    if(score<best){hand=candidate;best=score}
    return m
  }
  evaluate(base)
  // The native shapes already lean. Measure their rendered lean before
  // applying shear; the studio slider limits do not apply to these trials.
  // Keep print shapes as individual candidates. A print-only starting
  // alphabet makes all unseen letters look typeset on the control line.
  const families=expanded?['round','angular','quick','semi']:['round','angular','print']
  for(const family of families){
    const h={...base,family,rhythm,joins,roughness:clamp(.66*rhythm,18,52),flourish:78}
    if(family==='semi')Object.assign(h,{family:'round',semi:true,personalForms:semi})
    if(family==='quick')Object.assign(h,{family:'round',quick:true,personalForms:{...extra,...quick}})
    const native=synth(text,{...h,slant:0},true).angle
    const tilt=Math.atan(Math.tan(ref.angle*Math.PI/180)-Math.tan(native*Math.PI/180))*180/Math.PI
    for(const shift of [-6,0,6]){
      const slant=clamp(tilt+shift,-36,30)
      const initial=synth(text,{...h,slant})
      for(const spacing of [6,16,28]){
        const width=clamp(100*ref.aspect/initial.aspect-(spacing-15)*.8,80,120)
        evaluate({...h,slant,width,spacing})
      }
    }
  }
  const letters=[...new Set(text)].filter(c=>pen.library[c]?.length>1)
  for(const c of letters){
    const current=hand
    const personalForms={...current.personalForms}
    delete personalForms[c]
    for(const [i] of pen.library[c].entries()){
      if(!current.personalForms?.[c]&&i===pen.baseForm(current.family,c))continue
      evaluate({...current,personalForms,forms:{...current.forms,[c]:[i]}})
    }
    if(extra[c])evaluate({...current,personalForms:{...current.personalForms,[c]:extra[c]}})
    if(expanded)for(const glyph of newForms(c)){
      if(glyph!==current.personalForms?.[c])evaluate({...current,personalForms:{...personalForms,[c]:glyph}})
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
