<script setup lang="ts">
import {computed,shallowRef} from 'vue'
import type {Hand} from '../data/model'
import {engine,formName,type RenderHand} from './engine'
import {axisValue,inContext,questions,range,type Question} from './fit'
import {fallbackText,handwritingSample} from './samples'

const props=defineProps<{text:string;hand:Hand;personal:RenderHand['personalForms'];selection:boolean;fixed?:boolean}>()
const emit=defineEmits<{change:[hand:Hand]}>()
const material=handwritingSample(props.text)
const source=material.fallback?fallbackText:props.text
const plan=shallowRef(questions(source,props.hand,c=>engine.library[c]?.length>1&&!props.personal?.[c]))
const history=shallowRef<{hand:Hand;plan:Question[]}[]>([])
const sample=material.sample
function familyChoices(){
  return Object.entries(engine.families).map(([family,{name}])=>({name,hand:engine.withFamily(props.hand,family)}))
}
const latin=/[a-z]/i.test(source)&&!/[а-яё]/i.test(source)
function axisText(axis:string){
  if(axis==='roughness'||axis==='rhythm')return latin?'little little little\nminimum minimum':'молоко молоко молоко\nшили шины шишки'
  if(axis==='joins'||axis==='flourish')return latin?'one more morning\nline little open':'поле помню пояс они\nлук угол стол молоко'
  return ''
}
function prepare(q:Question){
  const current=props.hand
  if(q.kind==='family')return {
    title:'Как вы обычно пишете?',hint:'Нажмите на образец. Дальше сравним отдельные буквы, наклон и расстояния.',
    text:sample,choices:familyChoices(),
  }
  if(q.kind==='form'){
    const c=q.letter
    return {title:'Как вы пишете «'+c+'»?',hint:'Буква выделена в словах. Смотрите на её форму и соединения с соседями.',
      text:inContext(source,c),
      choices:engine.library[c].map((_,i)=>({name:formName(c,i)??'Вариант '+(i+1),hand:{...current,forms:{...current.forms,[c]:[i]}}})),
    }
  }
  const {axis,fine}=q
  const values=range(current,axis,fine)
  if(axis.key==='width'&&!fine&&values[0]>66)values.push(52)
  const choices=values.sort((a,b)=>a-b).map(value=>({
    name:axis.name+' '+value+axis.unit,hand:{...current,[axis.key]:value},
  }))
  const diagnostic=axisText(axis.key)
  const excerpt=material.groups.map(group=>group.line).filter(Boolean).join('\n')||sample.split('\n')[0]
  return {title:fine?'Уточним '+axis.name.toLowerCase():axis.prompt,
    hint:axis.hint+' Сейчас '+axisValue(current,axis)+axis.unit+'.',
    text:diagnostic?diagnostic+'\n'+excerpt:sample,choices}
}
// Compare the same pair even if one candidate lifted elsewhere in the word.
function joinDetail(pages:SVGSVGElement[]){
  const joins=pages.map(page=>Array.from(page.querySelectorAll<SVGPathElement>('[data-pen-join]')))
  const matching=new Map(joins[1].map(path=>[path.dataset.penJoin,path]))
  let best=.18,focus=-1
  joins[0].forEach((a,i)=>{
    const b=matching.get(a.dataset.penJoin)
    if(!b)return
    const la=a.getTotalLength(),lb=b.getTotalLength()
    for(const t of [.25,.5,.75]){
      const p=a.getPointAtLength(t*la),q=b.getPointAtLength(t*lb)
      const distance=Math.hypot(p.x-q.x,p.y-q.y)
      if(distance>best){best=distance;focus=i}
    }
  })
  if(focus<0)return
  const chosen=joins[0][focus],center=chosen.getPointAtLength(chosen.getTotalLength()/2)
  return pages.map((page,i)=>{
    joins[i].find(path=>path.dataset.penJoin===chosen.dataset.penJoin)!.setAttribute('stroke','#008475')
    const detail=page.cloneNode(true) as SVGSVGElement
    detail.setAttribute('viewBox',[center.x-22,center.y-10,44,20].join(' '))
    return detail.outerHTML
  })
}
function render(q:Question){
  const {title,hint,text,choices}=prepare(q)
  const pages=choices.map(({hand})=>{
    const {page}=engine.render(text,{...hand,personalForms:props.personal},{interactive:q.kind==='form'})
    if(q.kind==='form')for(const group of page.querySelectorAll<SVGGElement>('[data-letter]')){
      if(group.dataset.letter===q.letter)group.setAttribute('stroke','#008475')
    }
    return page
  })
  const zoom=q.kind==='axis'&&q.axis.key==='flourish'
  const details=zoom?joinDetail(pages):undefined
  if(zoom&&!details)return {title,hint,cards:[]}
  const w=Math.max(q.kind==='form'?180:340,...pages.map(page=>page.viewBox.baseVal.width))
  const h=Math.max(...pages.map(page=>page.viewBox.baseVal.height))
  const seen=new Set<string>()
  const cards=choices.flatMap(({name,hand},i)=>{
    const page=pages[i]
    page.setAttribute('viewBox','0 0 '+w+' '+h)
    const image=page.outerHTML
    if(seen.has(image))return []
    seen.add(image)
    return [{name,hand,image,zoom:details?.[i],glyph:q.kind==='form'?engine.render(q.letter,{...hand,roughness:0}).page.outerHTML:''}]
  })
  return {title,hint,cards}
}
const round=computed(()=>{
  for(const [i,question] of plan.value.entries()){
    const result=render(question)
    if(result.cards.length>1)return {...result,question,i}
  }
  return null
})
function answer(hand?:Hand){
  const current=round.value
  if(!current)return
  const {question,i}=current
  const next=plan.value.slice(i+1)
  history.value=[...history.value,{hand:props.hand,plan:plan.value}]
  if(hand&&question.kind==='axis'&&!question.fine&&axisValue(hand,question.axis)!==axisValue(props.hand,question.axis)){
    next.push({...question,fine:true})
  }
  plan.value=next
  if(hand)emit('change',hand)
}
function back(){
  const last=history.value.at(-1)!
  history.value=history.value.slice(0,-1)
  plan.value=last.plan
  emit('change',last.hand)
}
defineExpose({round})
const subtitle=props.fixed?'Слова из образца':material.fallback?'Пример текста':props.selection?'Ваше выделение':'Слова из документа'
const full=computed(()=>engine.render(sample,{...props.hand,personalForms:props.personal}).page.outerHTML)
</script>
<template>
  <div class="fit">
    <template v-if="round">
      <div class="fit-top">
        <span class="counter">Проба {{history.length+1}} · {{round.question.kind==='family'?'Основа':round.question.kind==='form'?'Начертание':round.question.axis.name}}</span>
        <button v-if="history.length" class="link-btn" @click="back">Отменить выбор</button>
      </div>
      <h3 aria-live="polite">{{round.title}}</h3>
      <p class="meta">{{round.hint}}</p>
      <div class="comparison" :class="{three:round.cards.length>2&&round.cards.length!==4,bases:round.question.kind==='family'}">
        <button v-for="(card,i) in round.cards" :key="i" class="candidate" @click="answer(card.hand)">
          <span class="candidate-paper" aria-hidden="true">
            <span v-if="card.zoom" class="zoom" v-html="card.zoom"></span>
            <span v-if="card.glyph" class="detail" v-html="card.glyph"></span>
            <span class="excerpt" v-html="card.image"></span>
          </span>
          <span class="candidate-label">{{card.name}} <span aria-hidden="true">→</span></span>
        </button>
      </div>
      <div class="fit-actions">
        <button v-if="round.question.kind!=='family'" class="quiet" @click="answer()">Оставить как есть</button>
        <span class="remaining">Ещё сравнений · {{plan.length-round.i-1}}</span>
      </div>
      <div class="coverage">
        <span>{{round.question.kind==='axis'&&axisText(round.question.axis.key)?'Пробные слова и '+subtitle.toLowerCase():subtitle}}</span>
        <template v-if="round.question.kind!=='form'">
          <span v-for="g in material.groups" :key="g.label" :title="g.covered+' из '+g.total+' вхождений пар и троек'">{{g.label}} · {{Math.round(100*g.covered/g.total)}}% сочетаний</span>
        </template>
      </div>
    </template>
    <template v-else>
      <h3>Основа готова</h3>
      <p class="meta">Вы прошли {{history.length}} сравнений. Дальше можно уточнить параметры и отдельные буквы.</p>
      <div class="fit-result" v-html="full"></div>
      <button v-if="history.length" class="link-btn" @click="back">Отменить выбор</button>
    </template>
  </div>
</template>
<style scoped>
.fit-top,.coverage,.fit-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px 16px}
.fit-top{min-height:32px;justify-content:space-between;margin-bottom:5px}
.counter{color:var(--accent);font-size:.82rem;font-weight:600}
.fit h3{font-size:1.28rem;letter-spacing:-.02em}
.fit .meta{margin-top:6px}
.comparison{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:20px 0 14px}
.comparison.three{grid-template-columns:repeat(3,minmax(0,1fr))}
.bases .excerpt :deep(svg){max-height:16vh}
.candidate{display:flex;flex-direction:column;overflow:hidden;border-radius:13px;border:1px solid var(--line);padding:0;color:var(--text);text-align:left}
.candidate:hover:enabled,.candidate:focus-visible{border-color:var(--accent);background:var(--tint);filter:none;box-shadow:0 3px 12px #1b4aa416}
.candidate-paper,.fit-result{display:grid;place-items:center;background:repeating-linear-gradient(#fbfcff 0 24px,#e8eef9 24px 25px);width:100%;padding:10px}
.fit-result{max-width:460px;margin:20px auto;border-radius:10px}
.candidate-paper{flex:1}
.excerpt{width:100%}
.zoom{width:min(184px,80%);border-radius:8px;overflow:hidden;margin:4px auto;background:#fff;box-shadow:0 0 0 1px #e0e7ee}
.zoom :deep(svg){max-height:10vh}
.detail :deep(svg){height:96px;max-width:150px}
@media(max-width:680px){.candidate-paper:has(.detail){grid-template-columns:66px minmax(0,1fr)}.detail :deep(svg){height:72px}}
.fit :deep(svg){display:block;width:100%;max-height:29vh}
.candidate-label{display:flex;align-items:center;justify-content:space-between;width:100%;padding:12px 14px;font-size:.91rem;font-weight:600;border-top:1px solid var(--line)}
.candidate-label span{color:var(--accent);font-size:1.2rem}
.fit .link-btn{font-size:.84rem}
.fit-actions{justify-content:space-between}
.coverage{margin-top:18px;font-size:.78rem;color:var(--muted)}
.remaining{font-size:.82rem;color:var(--muted)}
@media(max-width:680px){
  .comparison,.comparison.three{grid-template-columns:1fr;gap:8px;margin:12px 0}
  .fit :deep(svg){max-height:17vh}
  .zoom :deep(svg){height:8vh}
  .zoom+.excerpt :deep(svg){max-height:11vh}
  .three :deep(svg){max-height:12vh}
  .candidate-label{padding:4px 10px;font-size:.83rem}
  .candidate-label span{font-size:1rem}
  .candidate-paper{padding:4px}
  .fit-top .link-btn{font-size:.76rem;padding:4px 6px}
  .fit h3{font-size:1.1rem}
  .fit .meta{font-size:.82rem}
}
</style>
