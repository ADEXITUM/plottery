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
import {features,synth,base,distance} from './photo.js'
export {features,synth,base}
const pen=window.PocherkPen
const clamp=(x,a,b)=>Math.round(Math.min(b,Math.max(a,x)))
export function crop(img,[x,y,w,h]){
  const canvas=document.createElement('canvas'),k=img.naturalWidth/770
  canvas.width=Math.round(w*k);canvas.height=Math.round(h*k)
  canvas.getContext('2d').drawImage(img,Math.round(x*k),Math.round(y*k),canvas.width,canvas.height,0,0,canvas.width,canvas.height)
  return canvas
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
    const count=compact?pen.legacyCount[c]:pen.originalCount[c]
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
