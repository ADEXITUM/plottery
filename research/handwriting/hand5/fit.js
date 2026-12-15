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
export function features(canvas){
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
  return {angle,aspect:(right-left)/body,gaps:gaps/(right-left+1),bridges:bridges/(right-left+1),spread,body,lo,hi}
}
export function synth(text,hand){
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
  return features(canvas)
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
