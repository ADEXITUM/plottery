<script setup lang="ts">
import {computed,onMounted,onBeforeUnmount,ref,shallowRef} from 'vue'
import type {BedProfile,Hand,LetterDocument} from '../data/model'
import {snapshot,useStudio} from '../data/store'
import {engine,type RenderHand} from '../handwriting/engine'
import {suggestHands,yieldToEditor,type Proposal} from '../handwriting/fast-hand'
import {typeset} from '../rendering/pages'
import {defaultBed} from './bed'
import {estimatePage} from './page-time'
import {duration} from './timing'
import {printSpeed} from './print-speed'

type Time=ReturnType<typeof estimatePage>
type Choice=Proposal & {rows:Time[]}
const props=defineProps<{doc:LetterDocument;bed?:BedProfile;hand:RenderHand;times:Time[]}>()
const emit=defineEmits<{close:[];apply:[patch:Partial<Hand>]}>()
const store=useStudio(),modal=ref<HTMLDialogElement>()
const gap=ref(5),selected=ref(0),choices=shallowRef<Choice[]>([])
const progress=ref('Подбираем начертания…'),problem=ref(''),failed=ref(0)
const saving=ref(false),saved=ref(''),saveError=ref('')
const sample=props.doc.text.trim().slice(0,1000)
const abort=new AbortController()
const currentName=store.activeSavedHand?.name??engine.families[props.hand.family??'round']?.name??'Мой почерк'
const name=ref((currentName.slice(0,42)+' · быстрый'))
function summary(name:string,rows:Time[]){
  const sum=(key:keyof Time)=>rows.reduce((n,row)=>n+row[key],0)
  const vertical=sum('verticalSeconds'),travel=sum('travelSeconds')
  const ink=Math.max(0,sum('seconds')-vertical-travel)
  // The page estimator uses a 5 mm reference stroke. Only the Z term
  // varies with clearance, so no new SVG pass is needed for this slider.
  const up=vertical*gap.value/5
  return {name,seconds:ink+travel+up,up,travel,ink,pages:rows.length,lifts:sum('lifts')}
}
const current=computed(()=>summary('Сейчас',props.times))
const options=computed(()=>choices.value.map(v=>({...v,...summary(v.name,v.rows)})))
const best=computed(()=>options.value.reduce((a,b)=>!a||b.seconds<a.seconds?b:a,options.value[0]))
const result=computed(()=>options.value[selected.value])
const seconds=computed(()=>result.value?Math.round(current.value.seconds-result.value.seconds):0)
function choose(index:number){
  selected.value=index
  saveError.value=saved.value=''
}
async function save(){
  if(saving.value||!result.value||seconds.value<=0||!name.value.trim())return
  const draft=snapshot(store.state.handwriting)
  draft.hand={...draft.hand,...result.value.patch}
  delete draft.hand.review
  delete draft.savedId
  const existing=store.matchingHand(draft)
  if(existing){saved.value=existing.name;return}
  saving.value=true
  try{
    await store.saveHand(name.value,store.state.user.name,draft)
    saved.value=name.value.trim()
  }catch{saveError.value='Не удалось сохранить копию. Проверьте свободное место и попробуйте ещё раз.'}
  finally{saving.value=false}
}
async function compare(){
  try{
    const proposals=await suggestHands(props.doc,props.hand,printSpeed.value,gap.value,abort.signal,m=>progress.value=m)
    const measured:Choice[]=[]
    for(const [i,proposal] of proposals.entries()){
      abort.signal.throwIfAborted()
      try{
        const pages=typeset(props.doc,{...props.hand,...proposal.patch},props.bed)
        if(pages.issues.length||pages.absent.length)throw Error()
        const rows:Time[]=[]
        for(let j=0;j<pages.count;j++){
          progress.value='Вариант '+(i+1)+' из '+proposals.length+' · лист '+(j+1)+' из '+pages.count
          await yieldToEditor()
          abort.signal.throwIfAborted()
          rows.push(estimatePage(pages,j,printSpeed.value,props.bed??defaultBed))
        }
        measured.push({...proposal,rows})
      }catch(e){
        if(abort.signal.aborted)throw e
        failed.value++
      }
    }
    choices.value=measured
    if(measured.length)choose(options.value.indexOf(best.value))
    else if(failed.value)problem.value='Не удалось проверить все листы. Проверьте поля и укладку бумаги.'
  }catch{if(!abort.signal.aborted)problem.value='Не удалось сравнить начертания.'}
  finally{progress.value=''}
}
onMounted(()=>{
  modal.value?.showModal()
  if(sample)void compare()
  else progress.value=''
})
onBeforeUnmount(()=>abort.abort())
// Find a short, readable example with visible changes. The actual estimate
// always comes from the full layout, including images and line breaks.
const example=computed(()=>{
  const alternative={...props.hand,...result.value?.patch}
  const changed=result.value?.changed??[]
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
    if(extra.length>=3||!result.value)break
  }
  return {images,highlighted}
})
</script>
<template>
  <dialog ref="modal" aria-labelledby="speed-title" @cancel.prevent="emit('close')">
    <header><h2 id="speed-title">Подобрать быстрый почерк</h2><button class="dismiss" aria-label="Закрыть сравнение" @click="emit('close')">×</button></header>
    <p>Весь документ · {{printSpeed==='fast'?'5000':'1800'}} мм/мин · без пауз для смены бумаги</p>
    <p v-if="progress" role="status">{{progress}}</p>
    <div v-if="options.length>1" class="choices">
      <button v-for="(variant,i) in options" :key="variant.name" :aria-pressed="selected===i" :disabled="saving" @click="choose(i)">
        {{variant.name}} · {{duration(variant.seconds)}} <small v-if="variant===best&&variant.seconds<current.seconds">самый быстрый</small>
      </button>
    </div>
    <div class="options">
      <section v-for="(item,i) in result?[current,result]:[current]" :key="item.name">
        <h3>{{item.name}} · {{item.pages}} стр.</h3>
        <strong>≈ {{duration(item.seconds)}}</strong>
        <div v-if="sample" class="ink" v-html="example.images[i]"></div>
        <dl>
          <dt>Письмо</dt><dd>{{duration(item.ink)}}</dd>
          <dt>Подъёмы ({{item.lifts}}) и спуски</dt><dd>{{duration(item.up)}}</dd>
          <dt>Переезды</dt><dd>{{duration(item.travel)}}</dd>
        </dl>
      </section>
    </div>
    <p v-if="result&&example.highlighted" class="legend">Зелёным показаны дополнительные соединения.</p>
    <p v-if="problem" role="alert">{{problem}}</p>
    <template v-else-if="!progress">
      <template v-if="result">
        <b v-if="seconds>0">Экономия около {{duration(seconds)}} · {{Math.round(100*seconds/current.seconds)}}%</b>
        <p v-else>Этот вариант не экономит время при выбранном зазоре.</p>
        <p>Связность 100%<template v-if="result.patch.connection==='wave'"> · соединения волной</template>.
          <template v-if="result.changed.length&&result.changed.length<=8">Новые начертания для {{result.changed.join(', ')}}. </template>
          Размер и нарисованные вручную буквы сохранены. Проверьте разборчивость и переносы перед печатью.</p>
        <details v-if="result.changed.length>8"><summary>Изменённые буквы · {{result.changed.length}}</summary><p>{{result.changed.join(', ')}}</p></details>
        <p v-if="failed">Варианты, которые не прошли проверку всех листов, исключены.</p>
      </template>
      <p v-else>{{sample?'Для этих букв нет других подходящих начертаний.':'В работе нет основного текста для подбора букв.'}}</p>
    </template>
    <label class="gap">Зазор для оценки · {{gap}} мм
      <input type="range" min="0.5" max="10" step="0.1" v-model.number="gap" :disabled="!!progress||saving" aria-label="Зазор для оценки">
    </label>
    <details class="why">
      <summary>Как писать быстрее</summary>
      <p v-if="current.lifts">На подъёмы и спуски уходит {{Math.round(100*current.up/current.seconds)}}% времени. При этом зазоре 100 лишних отрывов добавляют около {{duration(100*current.up/current.lifts)}}.</p>
      <p>Начните с частых букв внутри слова. Выберите форму с входом слева и выходом справа, без отдельной перекладины. Даже при связности 100% перо поднимается, если буквы нельзя соединить.</p>
      <p>Сравните время всего листа. Длинная петля иногда стоит дороже отрыва. Если много времени занимают переезды, попробуйте «Печатать строки змейкой» на черновике.</p>
      <p>Подбор сравнивает начертания в сочетаниях из вашего текста при ходе 5 мм. Ползунок уточняет прогноз по измеренному зазору и не меняет калибровку. Фактическая скорость зависит от разгона и плоттера.</p>
    </details>
    <template v-if="seconds>0">
      <p v-if="saved" role="status">В моих почерках есть «{{saved}}». Текущая работа не изменилась.</p>
      <form v-else class="save" @submit.prevent="save">
        <input v-model="name" aria-label="Название быстрого почерка" maxlength="60" :disabled="saving">
        <button class="quiet" :disabled="saving||!name.trim()">Сохранить отдельно</button>
      </form>
      <p v-if="saveError" role="alert">{{saveError}}</p>
    </template>
    <footer><button class="quiet" @click="emit('close')">Оставить текущий</button><button v-if="seconds>0" :disabled="saving" class="primary" @click="emit('apply',result.patch)">Применить к документу</button></footer>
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
.choices,.save,.gap{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:14px}
.choices button{font-size:.84rem;padding:8px;border-radius:9px;border:1px solid var(--line);white-space:normal}
.choices [aria-pressed=true]{border-color:var(--accent);color:var(--accent);background:var(--tint)}
.choices small{display:block}
.why{padding:10px 0;border-bottom:1px solid var(--line)}
summary{cursor:pointer;color:var(--accent);font-weight:600}
.gap input,.save input{flex:1;min-width:120px;width:100%}
.gap{font-size:.84rem}
.save input{padding:9px 10px;border:1px solid var(--line);border-radius:8px}
dialog button{white-space:normal}
@media(max-width:620px){.options{gap:6px;margin:10px 0}section{padding:10px}dl{margin-top:5px;gap:2px}.ink :deep(svg){height:39px}strong{font-size:1.13rem}}
</style>
