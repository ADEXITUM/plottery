<script setup lang="ts">
import {computed,nextTick,onMounted,ref} from 'vue'
import {useStudio} from '../data/store'
import type {BedProfile,Hand,LetterDocument,Records} from '../data/model'
import {typeset} from '../rendering/pages'
import {engine,type RenderHand} from './engine'
import LetterChoices from './LetterChoices.vue'

const props=defineProps<{
  doc:LetterDocument; hand:RenderHand; bed?:BedProfile; selection:string; pageCount:number; welcome:boolean; adding?:boolean
}>()
const emit=defineEmits<{close:[];apply:[handwriting:Records['handwriting']]}>()
const store=useStudio()
const modal=ref<HTMLDialogElement>(),stageHeading=ref<HTMLElement>()
const initialFamily=props.hand.family??'round'
const current=engine.families[initialFamily]?initialFamily:'round'
const selected=ref(current),step=ref(0),direction=ref('forward')
const stages=['Стиль','Настройка','Результат']
const axes=[
  {key:'slant',name:'Наклон',min:-8,max:22,unit:'°'},
  {key:'spacing',name:'Интервалы',min:0,max:80,unit:''},
  {key:'joins',name:'Связность',min:0,max:100,unit:'%'},
  {key:'roughness',name:'Неровность',min:0,max:100,unit:'%'},
] as const
const draft=ref(makeHand(current))
const libraryOnly=ref([...store.state.handwriting.libraryOnly??[]])
const letter=ref('')
const source=computed(()=>props.selection.trim()||props.doc.text.trim()||'Маша пишет письмо. За рекой шумит лес.')
const sourceLabel=computed(()=>props.selection.trim()?'Выделенный текст':props.doc.text.trim()?'Фрагмент документа':'Пример текста')
const name=ref(''),author=ref(store.state.user.name),save=ref(!!props.adding),busy=ref(false),error=ref('')
const sample=computed(()=>{
  const text=source.value.replace(/\s+/g,' ')
  const chars=Array.from(text)
  const start=chars.slice(0,54).join('')
  const space=start.lastIndexOf(' ')
  const excerpt=chars.length<=54?text:(space>40?start.slice(0,space):start)+'…'
  const lines:string[]=[]
  let line=''
  for(const word of excerpt.split(' ')) {
    if(line && Array.from(line+' '+word).length>21) {
      lines.push(line);line=word
    } else line=line?line+' '+word:word
  }
  return [...lines,line].join('\n')
})
function makeHand(family:string):Hand {
  const {personalForms:_,...hand}=props.hand
  return family===current?hand:engine.withFamily(hand,family)
}
function previews(hands:RenderHand[]) {
  const views=hands.map(hand=>engine.render(sample.value,hand).page)
  const width=Math.max(370,...views.map(page=>page.viewBox.baseVal.width))
  const height=Math.max(90,...views.map(page=>page.viewBox.baseVal.height))
  return views.map(page=>{
    page.setAttribute('viewBox',`0 0 ${width} ${height}`)
    page.setAttribute('aria-hidden','true')
    return page.outerHTML
  })
}
const cards=computed(()=>{
  const entries=Object.entries(engine.families)
  const images=previews(entries.map(([family])=>({...makeHand(family),personalForms:props.hand.personalForms})))
  return entries.map(([family,{name}],i)=>({family,name,image:images[i]}))
})
const letters=computed(()=>[...new Set(Array.from(sample.value))].filter(c=>engine.library[c]?.length&&/\p{L}|\d/u.test(c)))
const newHand=computed(()=>{
  const personalForms={...store.drawings}
  for(const c of libraryOnly.value)delete personalForms[c]
  return {...draft.value,personalForms}
})
const liveSample=computed(()=>previews([newHand.value])[0])
const result=computed(()=>previews([props.hand,newHand.value]))
const total=computed(()=>typeset(props.doc,newHand.value,props.bed).count)

function choose(family:string) {
  if(selected.value===family)return
  selected.value=family;reset()
}
function reset() {
  draft.value=makeHand(selected.value)
  libraryOnly.value=[...store.state.handwriting.libraryOnly??[]]
}
function chooseLetter(value:number|'own') {
  const c=letter.value, skipped=new Set(libraryOnly.value)
  if(value==='own')skipped.delete(c)
  else {
    draft.value={...draft.value,forms:{...draft.value.forms,[c]:[value]}}
    if(store.drawings[c])skipped.add(c)
  }
  libraryOnly.value=[...skipped]
}
function setAxis(key:typeof axes[number]['key'],event:Event) {
  const value=(event.target as HTMLInputElement).valueAsNumber
  draft.value={...draft.value,[key]:value,locked:[...new Set([...draft.value.locked,key])]}
}
async function go(next:number) {
  direction.value=next>step.value?'forward':'backward'
  step.value=next
  await nextTick()
  modal.value?.scrollTo({top:0})
}
function close() {
  if(busy.value)return
  modal.value?.close();emit('close')
}
async function apply() {
  if(busy.value||save.value&&!name.value.trim())return
  busy.value=true;error.value=''
  try {
    const hand={...draft.value}
    if(selected.value!==current||hand.forms!==props.hand.forms||axes.some(axis=>hand[axis.key]!==props.hand[axis.key])
      ||libraryOnly.value.join()!==(store.state.handwriting.libraryOnly??[]).join())delete hand.review
    const handwriting={...store.state.handwriting,hand,libraryOnly:libraryOnly.value}
    if(save.value)await store.saveHand(name.value,author.value,handwriting)
    modal.value?.close();emit('apply',handwriting)
  } catch {error.value='Не удалось сохранить почерк. Попробуйте снова.'}
  finally{busy.value=false}
}
onMounted(()=>modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="style-picker" aria-labelledby="style-title" @cancel.prevent="close">
    <header class="picker-head">
      <h2 id="style-title" tabindex="-1" autofocus>Подбор почерка</h2>
      <button type="button" class="dismiss" aria-label="Закрыть подбор почерка" :disabled="busy" @click="close">×</button>
    </header>
    <ol class="stage-track" aria-label="Шаги подбора">
      <li v-for="(stage,i) in stages" :key="stage" :aria-current="i===step?'step':undefined" :class="{past:i<step}">{{stage}}</li>
    </ol>
    <div class="picker-stage"><Transition :name="direction" mode="out-in" @after-enter="stageHeading?.focus({preventScroll:true})">
      <section :key="step" class="picker-body" :aria-label="stages[step]">
        <template v-if="step===0">
          <h3 ref="stageHeading" tabindex="-1">Выберите основу почерка</h3>
          <p class="meta">Почерк изменится во всём документе. Здесь можно сравнить варианты на одном фрагменте.</p>
          <fieldset><legend>{{sourceLabel}}</legend>
            <div class="style-options">
              <label v-for="card in cards" :key="card.family" class="style-option">
                <span class="option-head">
                  <input type="radio" name="handwriting-style" :value="card.family" :checked="selected===card.family" @change="choose(card.family)">
                  <span>{{card.name}}</span><small v-if="card.family===current">Сейчас</small>
                </span>
                <span class="style-sample" aria-hidden="true" v-html="card.image"></span>
              </label>
            </div>
          </fieldset>
        </template>
        <template v-else-if="step===1">
          <h3 ref="stageHeading" tabindex="-1">Настройте почерк под себя</h3>
          <div class="tune-grid">
            <div class="axis-list">
              <label v-for="axis in axes" :key="axis.key">
                <span>{{axis.name}}</span><output>{{draft[axis.key]}}{{axis.unit}}</output>
                <input type="range" :aria-label="axis.name" :min="axis.min" :max="axis.max" :value="draft[axis.key]" @input="setAxis(axis.key,$event)">
              </label>
              <button class="link-btn" @click="reset">Сбросить уточнения</button>
            </div>
            <div class="paper-preview"><p>{{sourceLabel}}</p><div class="style-sample" aria-hidden="true" v-html="liveSample"></div></div>
          </div>
          <details v-if="letters.length" class="letter-tune">
            <summary>Начертания отдельных букв</summary>
            <select v-model="letter" aria-label="Буква для настройки"><option value="">Выбрать букву</option><option v-for="c in letters" :key="c">{{c}}</option></select>
            <LetterChoices v-if="letter" :letter="letter" :hand="newHand" :own="store.drawings[letter]" @choose="chooseLetter"/>
          </details>
        </template>
        <template v-else>
          <h3 ref="stageHeading" tabindex="-1">Сравните результат</h3>
          <div class="review-grid">
            <div v-for="(image,i) in result" :key="i" class="paper-preview">
              <p>{{i===0?'Текущий почерк':'После настройки'}}</p><div class="style-sample" aria-hidden="true" v-html="image"></div>
            </div>
          </div>
          <p v-if="doc.text.trim()||doc.blocks.length" class="result-count meta">
            {{total===pageCount?`Листов в документе: ${total}`:`Листов после смены почерка: ${total} (сейчас ${pageCount})`}}
          </p>
          <label class="save-choice"><input v-model="save" type="checkbox" :disabled="busy"> Сохранить в мои почерки</label>
          <div v-if="save" class="name-fields">
            <label>Название<input v-model="name" :disabled="busy" maxlength="60" placeholder="Для конспектов"></label>
            <label>Автор<input v-model="author" :disabled="busy" maxlength="60" placeholder="Имя, если нужно"></label>
          </div>
        </template>
      </section>
    </Transition></div>
    <footer class="picker-footer">
      <div>
        <p v-if="error" class="warning" role="alert">{{error}}</p>
      </div>
      <div class="picker-actions">
        <button type="button" class="quiet" :disabled="busy" @click="step?go(step-1):close()">{{step||welcome?'Назад':'Отмена'}}</button>
        <button v-if="step<2" type="button" class="primary" @click="go(step+1)">{{step===0?'Настроить':'Посмотреть результат'}}</button>
        <button v-else type="button" class="primary" :disabled="busy||save&&!name.trim()" @click="apply">{{save?'Сохранить и применить':'Применить почерк'}}</button>
      </div>
    </footer>
  </dialog>
</template>

<style scoped>
.style-picker {width:min(930px,calc(100% - 28px));max-height:calc(100dvh - 28px);margin:auto;padding:0;overflow:auto;border:1px solid var(--line);border-radius:18px;background:var(--surface);color:var(--text)}
.style-picker::backdrop {background:#14232ca3}
.picker-head,.picker-body,.picker-footer,.stage-track {padding-inline:clamp(16px,4vw,30px)}
.picker-head,.picker-footer,.picker-actions {display:flex;align-items:center;justify-content:space-between;gap:12px}
.picker-head {padding-block:16px 6px}
.picker-head h2 {font-size:clamp(1.25rem,3vw,1.6rem)}
.picker-head h2:focus-visible {outline:none}
.picker-head .dismiss {width:40px;height:40px;flex:none}
.stage-track {list-style:none;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0;padding-block:6px 0;border-bottom:1px solid var(--line)}
.stage-track li {padding:0 4px 7px;border-bottom:2px solid transparent;color:var(--muted);font-size:.83rem;font-weight:620}
.stage-track [aria-current=step] {color:var(--accent);border-color:var(--accent)}
.stage-track .past {border-color:var(--line)}
.picker-stage {min-height:300px}
.picker-body {padding-block:18px 22px;min-height:300px}
.picker-body h3 {font-size:1.05rem;margin-bottom:12px}
.picker-body h3:focus-visible {outline:none}
.picker-body fieldset {margin:0}
.picker-body legend {color:var(--muted);font-size:.83rem;font-weight:500;margin-bottom:9px}
.style-options,.review-grid,.tune-grid {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.review-grid,.tune-grid {grid-template-columns:repeat(2,minmax(0,1fr))}
.style-option,.paper-preview {display:flex;flex-direction:column;min-width:0;border:1px solid var(--line);border-radius:12px;overflow:hidden}
.style-option {cursor:pointer}
.style-option:has(input:checked) {border-color:var(--accent);background:var(--tint);box-shadow:0 0 0 1px var(--accent)}
.style-option:hover {border-color:var(--accent)}
.style-option:has(input:focus-visible) {outline:3px solid var(--accent);outline-offset:3px}
.option-head,.paper-preview p {padding:8px 10px;font-size:.88rem;font-weight:620}
.option-head {display:flex;align-items:center;gap:8px;min-height:44px}
.option-head input,.axis-list input,.save-choice input {accent-color:var(--accent)}
.option-head input {margin:0;flex:none;width:16px;height:16px}
.option-head input:focus-visible {outline:none}
.option-head small {margin-left:auto;color:var(--muted);font-size:.72rem;font-weight:500}
.style-sample {flex:1;display:flex;align-items:center;border-top:1px solid var(--line);background:#fbfcfa;padding:4px}
.style-sample :deep(svg) {width:100%;height:auto;display:block}
.tune-grid {align-items:start}
.axis-list {display:grid;gap:14px}
.axis-list label {display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:.88rem}
.axis-list output {color:var(--muted);font-variant-numeric:tabular-nums}
.axis-list input {grid-column:1/-1;margin:0;width:100%;min-height:22px}
.axis-list button {justify-self:start}
.letter-tune {margin-top:16px;border-top:1px solid var(--line);padding-top:12px}
.letter-tune summary {cursor:pointer;font-size:.9rem}
.letter-tune select {margin:10px 0}
.letter-tune fieldset {padding-bottom:3px}
.result-count {margin-top:12px}
.save-choice {display:flex;gap:8px;align-items:center;font-size:.9rem;margin-top:16px}
.name-fields {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:10px}
.name-fields label {display:grid;gap:4px;font-size:.86rem}
.name-fields input {padding:8px 10px;min-height:40px;width:100%}
.picker-footer {position:sticky;bottom:0;min-height:72px;padding-block:12px;border-top:1px solid var(--line);background:var(--surface)}
.picker-actions {justify-content:flex-end;flex-shrink:0}
.picker-actions button {min-height:42px}
.forward-enter-active,.forward-leave-active,.backward-enter-active,.backward-leave-active {transition:opacity .15s ease,transform .15s ease}
.forward-enter-from,.backward-leave-to {opacity:0;transform:translateX(8px)}
.backward-enter-from,.forward-leave-to {opacity:0;transform:translateX(-8px)}
@media(max-width:700px) {
  .style-options,.tune-grid {grid-template-columns:1fr}
  .style-sample :deep(svg) {max-width:420px}
  .picker-footer {flex-wrap:wrap}
  .picker-actions {margin-left:auto}
}
@media(max-width:440px) {
  .review-grid,.name-fields {grid-template-columns:1fr}
  .picker-actions {width:100%}
  .picker-actions .primary {flex:1}
}
@media(prefers-reduced-motion:reduce) {
  .forward-enter-active,.forward-leave-active,.backward-enter-active,.backward-leave-active {transition:none}
}
</style>

