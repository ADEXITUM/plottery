<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref} from 'vue'
import type {BedProfile,Hand,LetterDocument} from '../data/model'
import {engine,type RenderHand} from '../handwriting/engine'
import {moreConnected} from '../handwriting/hand-time'
import {typeset} from '../rendering/pages'
import {estimatePage} from './page-time'
import {duration} from './timing'
import {printSpeed} from './print-speed'

type Time=ReturnType<typeof estimatePage>
const props=defineProps<{doc:LetterDocument;bed?:BedProfile;hand:RenderHand;times:Time[]}>()
const emit=defineEmits<{close:[];apply:[patch:Partial<Hand>]}>()
const modal=ref<HTMLDialogElement>()
const {patch,changed}=moreConnected(props.hand)
const alternative={...props.hand,...patch}
const sample=props.doc.text.trim().slice(0,500)
const same=!sample||(!changed.length&&props.hand.joins===100)
const done=ref(0),count=ref(0),problem=ref('')
// Find a short, readable example with visible changes. The actual estimate
// always comes from the full layout, including images and line breaks.
function examples(){
  const words=sample.split(/\s+/u)
  let best=-1,images=['',''],highlighted=false
  for(let trial=0;words.length&&trial<10;trial++){
    let text=Array.from(words.shift()!).slice(0,22).join('')
    while(words.length&&text.length+words[0].length<22)text+=' '+words.shift()
    const [before,after]=[props.hand,alternative].map(h=>engine.render(text,h).page)
    const joins=new Set(Array.from(before.querySelectorAll('[data-pen-join]'),p=>p.getAttribute('data-pen-join')))
    const extra=Array.from(after.querySelectorAll('[data-pen-join]')).filter(p=>!joins.has(p.getAttribute('data-pen-join')))
    const score=extra.length*3+Array.from(text).filter(c=>changed.includes(c)).length
    if(score<=best)continue
    best=score
    for(const path of extra){
      path.setAttribute('stroke','#008475')
      path.setAttribute('stroke-width','3')
    }
    const width=Math.max(before.viewBox.baseVal.width,after.viewBox.baseVal.width)
    for(const page of [before,after])page.viewBox.baseVal.width=width
    images=[before.outerHTML,after.outerHTML]
    highlighted=extra.length>0
    if(extra.length>=3||same)break
  }
  return {images,highlighted}
}
const {images,highlighted}=examples()
function summary(name:string,rows:Time[],svg:string){
  const sum=(key:keyof Time)=>rows.reduce((n,row)=>n+row[key],0)
  const seconds=sum('seconds'),up=sum('verticalSeconds'),travel=sum('travelSeconds')
  return {name,seconds,up,travel,ink:Math.max(0,seconds-up-travel),pages:rows.length,lifts:sum('lifts'),
    svg}
}
const current=summary('Сейчас',props.times,images[0])
const result=ref<ReturnType<typeof summary>>()
const saving=computed(()=>result.value?Math.round(current.seconds-result.value.seconds):0)
let timer:ReturnType<typeof setTimeout>
onMounted(()=>{
  modal.value?.showModal()
  if(same)return
  timer=setTimeout(()=>{
    try{
      const pages=typeset(props.doc,alternative,props.bed)
      if(pages.issues.length||pages.absent.length)throw Error()
      count.value=pages.count
      const rows:Time[]=[]
      const read=()=>{
        try{
          rows.push(estimatePage(pages,done.value,printSpeed.value))
          if(++done.value<count.value)timer=setTimeout(read,12)
          else result.value=summary('Связнее',rows,images[1])
        }catch{problem.value='Не удалось рассчитать все страницы.'}
      }
      read()
    }catch{problem.value='Вариант не помещается в выбранные границы листа.'}
  },30)
})
onBeforeUnmount(()=>clearTimeout(timer))
</script>
<template>
  <dialog ref="modal" aria-labelledby="speed-title" @cancel.prevent="emit('close')">
    <header><h2 id="speed-title">Время печати документа</h2><button class="dismiss" aria-label="Закрыть сравнение" @click="emit('close')">×</button></header>
    <p>{{printSpeed==='fast'?'Быстрая':'Обычная'}} печать · ход 5 мм · без ожидания между листами</p>
    <div class="options">
      <section v-for="item in result?[current,result]:[current]" :key="item.name">
        <h3>{{item.name}} · {{item.pages}} стр.</h3>
        <strong>≈ {{duration(item.seconds)}}</strong>
        <div v-if="sample" class="ink" v-html="item.svg"></div>
        <dl>
          <dt>Письмо</dt><dd>{{duration(item.ink)}}</dd>
          <dt>Подъёмы и опускания ({{item.lifts}})</dt><dd>{{duration(item.up)}}</dd>
          <dt>Переезды без чернил</dt><dd>{{duration(item.travel)}}</dd>
        </dl>
      </section>
    </div>
    <p v-if="result&&highlighted" class="legend">На пробе зелёным выделены новые соединения.</p>
    <p v-if="problem" role="alert">{{problem}}</p>
    <p v-else-if="same">{{sample?'Связность уже максимальная. У отдельных букв и знаков остаются свои отрывы.':'На листе только объекты. Связность основного текста на них не влияет.'}}</p>
    <p v-else-if="!result" role="status">Проверяем более связный вариант · {{done}} из {{count}} стр.</p>
    <template v-else-if="saving>0">
      <b>Экономия около {{duration(saving)}} · {{Math.round(100*saving/current.seconds)}}%</b>
      <p>Связность 100%<template v-if="changed.length"> и новые формы для {{changed.join(', ')}}</template>. Изменится только текущая работа. Проверьте переносы перед печатью.</p>
    </template>
    <p v-else>Более связное письмо здесь не даёт выигрыша. Можно оставить текущий почерк.</p>
    <footer><button class="quiet" @click="emit('close')">Оставить текущий</button><button v-if="saving>0" class="primary" @click="emit('apply',patch)">Применить к документу</button></footer>
  </dialog>
</template>
<style scoped>
dialog{width:min(710px,94vw);max-height:90dvh;overflow:auto;padding:clamp(15px,3vw,26px);border:1px solid var(--line);border-radius:18px;margin:auto;background:var(--surface);color:var(--text);font-size:.9rem}
dialog::backdrop{background:#101c378f}
header,footer{display:flex;align-items:center;justify-content:space-between;gap:10px}
footer{flex-wrap:wrap;margin-top:20px}
h2{font-size:1.24rem}h3{font-size:.94rem}
p{color:var(--muted);line-height:1.45;margin-top:6px}
.options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px;margin:18px 0}
section{background:var(--bg);padding:14px;border-radius:12px;min-width:0}
strong{display:block;font-size:1.4rem;color:var(--accent);margin:5px 0}
.ink{background:white;border-radius:8px;padding:5px}
.ink :deep(svg){display:block;width:100%;height:56px}
.legend{font-size:.83rem;margin-bottom:12px}
dl{display:grid;grid-template-columns:1fr auto;gap:6px;font-size:.81rem;margin:14px 0 0}
dd{text-align:right;font-variant-numeric:tabular-nums;margin:0}
</style>
