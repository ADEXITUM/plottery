<script setup lang="ts">
import {computed,defineAsyncComponent,nextTick,onUnmounted,ref,watch} from 'vue'
import {track} from '../pilot/track'
import Brand from '../components/Brand.vue'
import Icon from '../components/Icon.vue'
import {engine,savedRenderHand} from '../handwriting/engine'
import {useWorkshop} from '../handwriting/workshop'
import HandAlphabet from '../handwriting/HandAlphabet.vue'
import HandAxes from '../handwriting/HandAxes.vue'
import HandComparison from '../handwriting/HandComparison.vue'
import HandReview from '../handwriting/HandReview.vue'
import HandTime from '../handwriting/HandTime.vue'
import PhotoFit from '../handwriting/PhotoFit.vue'
import {makeSample,sampleText,SampleOverflow} from './card'
import {defaultHandwriting,loadDraft,resetDraft,saveDraft} from './draft'
import {useSimulation} from './simulation'
import ContourTrial from './ContourTrial.vue'
import SamplePrint from './SamplePrint.vue'

const SimulationPanel=import.meta.env.VITE_INTERNAL_SIM==='1'?defineAsyncComponent(()=>import('./SimulationPanel.vue')):null
const Account=import.meta.env.VITE_EDITION==='demo'?defineAsyncComponent(()=>import('../pilot/Account.vue')):null
const contours=ref<InstanceType<typeof ContourTrial>>()

const loaded=loadDraft()
const warning=ref(loaded.warning)
const initial=ref(savedRenderHand(loaded.handwriting))
const workshop=ref(useWorkshop(loaded.handwriting,sampleText))
const generation=ref(0)
const tabs=['Стиль','Буквы','По примерам','По фото'] as const
type Tab=typeof tabs[number]
const tab=ref<Tab>('Стиль')
const body=ref<HTMLElement>()
const resetDialog=ref<HTMLDialogElement>(),review=ref<HTMLDialogElement>()
const full=ref<HTMLDialogElement>()
const comparing=ref(false),editing=ref(false)
const original=defaultHandwriting().hand
const families=Object.entries(engine.families).map(([id,{name}])=>({
  id,name,ink:engine.render('Перо',engine.withFamily(original,id)).page.outerHTML,
}))
const result=computed(()=>{
  try{return {card:makeSample(workshop.value.record)}}
  catch(e){return {problem:e instanceof Error?e.message:'Не удалось подготовить лист.',overflow:e instanceof SampleOverflow}}
})
const usbBusy=ref(false)
const sim=SimulationPanel?useSimulation(()=>result.value.card):null
const busy=computed(()=>usbBusy.value||sim?.phase==='preparing'||sim?.phase==='printing')
watch(()=>[workshop.value.record,generation.value] as const,([record,version],[,previous])=>{
  if(version!==previous)return
  track('style')
  warning.value=saveDraft(record)
})

async function open(value:Tab){
  tab.value=value
  await nextTick()
  body.value?.scrollTo(0,0)
  body.value?.focus({preventScroll:true})
}
function inspect(c:string){
  if(busy.value)return
  full.value?.close()
  review.value?.close()
  workshop.value.letter=c
  void open('Буквы').then(()=>body.value?.querySelector('.letter-bar')?.scrollIntoView({block:'start'}))
}
// Chrome may retarget a tap to a larger neighbouring glyph. Use the actual
// release point, but wait for click so scrolling never opens the alphabet.
let touch:{id:number;letter:string}|undefined
function rememberTouch(event:PointerEvent){
  const letter=document.elementFromPoint(event.clientX,event.clientY)?.closest<SVGGElement>('[data-letter]')?.dataset.letter
  touch=event.pointerType==='touch'&&letter?{id:event.pointerId,letter}:undefined
}
function pick(event:MouseEvent){
  const c=touch&&touch.id===(event as PointerEvent).pointerId?touch.letter:
    (event.target as Element).closest<SVGGElement>('[data-letter]')?.dataset.letter
  touch=undefined
  if(c)inspect(c)
}
function shrink(){
  const hand=workshop.value.draft
  workshop.value.draft={...hand,size:80,locked:[...new Set([...hand.locked,'size'])]}
  void open('Стиль')
}
function reset(){
  if(busy.value)return
  resetDialog.value?.close()
  warning.value=resetDraft()
  if(warning.value)return
  const blank=defaultHandwriting()
  initial.value=savedRenderHand(blank)
  workshop.value=useWorkshop(blank,sampleText)
  generation.value++
  void open('Стиль')
}

function prevent(event:Event){
  if(event.target instanceof HTMLInputElement&&event.target.closest('.account'))return
  event.preventDefault()
}
function shortcuts(event:KeyboardEvent){
  if((event.ctrlKey||event.metaKey)&&['KeyO','KeyS','KeyP','KeyV'].includes(event.code))prevent(event)
}
for(const type of ['dragover','drop','paste'])window.addEventListener(type,prevent)
window.addEventListener('keydown',shortcuts)
onUnmounted(()=>{
  for(const type of ['dragover','drop','paste'])window.removeEventListener(type,prevent)
  window.removeEventListener('keydown',shortcuts)
})
</script>

<template>
  <div class="trial">
    <header class="topbar"><div class="top-inner">
      <span class="brand"><Brand/></span>
      <div class="file-tools">
        <button class="quiet" :disabled="busy" @click="contours?.open()"><Icon name="image"/>Контур рисунка</button>
      </div>
      <div class="user-tools">
        <button class="guide-trigger" :disabled="busy" @click="resetDialog?.showModal()"><Icon name="undo"/>Начать заново</button>
        <Account v-if="Account" :handwriting="workshop.record" :blocked="busy||editing"/>
      </div>
    </div></header>
    <div v-if="warning" role="alert" class="storage-warning">{{warning}}</div>
    <div class="desk">
      <div class="sample-heading">
        <h1>Пробная печать</h1>
        <p>Настройте почерк и напечатайте лист А5 на своём плоттере.</p>
      </div>
      <SimulationPanel v-if="SimulationPanel&&sim" :sim="sim" :valid="!!result.card" :editing="editing"/>
      <SamplePrint v-else :card="result.card" :editing="editing" @busy="usbBusy=$event"/>
      <section class="sample-board" :class="{busy}" aria-label="Предпросмотр листа">
        <div class="sheet-tools">
          <div>
            <p>Нажмите на букву для правки.</p>
          </div>
          <button class="quiet" :disabled="!result.card||busy" @click="full?.showModal()">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6M7 10h6m-3-3v6"/></svg>
            Увеличить
          </button>
        </div>
        <div class="sample-area">
          <div v-if="result.card" class="sample-sheet" @pointerup="rememberTouch" @click="pick" v-html="result.card.preview.outerHTML"></div>
          <div v-else class="sample-error" role="alert">
            <p>{{result.problem}}</p>
            <button v-if="result.overflow&&workshop.draft.size>80" class="quiet" @click="shrink">Уменьшить размер до 80%</button>
            <button v-else class="quiet" @click="open(result.overflow?'Стиль':'Буквы')">Вернуться к настройкам</button>
            <p class="source">{{sampleText}}</p>
          </div>
        </div>
        <div class="caption">
          <span>А5 · 210 × 148 мм</span>
          <span>В пробе текст задан</span>
        </div>
      </section>
      <section class="tools" aria-label="Мастерская почерка" :inert="busy">
        <div class="tabs" role="group" aria-label="Настройки почерка">
          <button v-for="name in tabs" :key="name" :aria-pressed="tab===name" @click="open(name)">{{name}}</button>
        </div>
        <div :key="generation" ref="body" class="tools-body" :aria-label="tab" tabindex="-1">
          <template v-if="tab==='Стиль'">
            <h2>Выберите основу</h2>
            <div role="group" aria-label="Семейство почерка" class="bases">
              <button v-for="family in families" :key="family.id" :aria-pressed="workshop.draft.family===family.id"
                @click="workshop.draft=engine.withFamily(workshop.draft,family.id)">
                <span aria-hidden="true" v-html="family.ink"></span>{{family.name}}
              </button>
            </div>
            <div class="parameters">
              <h2>Параметры</h2>
              <button class="link-btn" @click="workshop.draft.seed=(workshop.draft.seed+1)>>>0"><Icon name="refresh"/>Написать ещё раз</button>
            </div>
            <HandAxes v-model="workshop.draft" @reset="workshop.resetAxes"/>
            <p class="reference">Сравнение скорости на отдельном контрольном абзаце А4</p>
            <HandTime :hand="workshop.newHand" :undo="workshop.canRestore" @faster="workshop.faster" @restore="workshop.restore"/>
          </template>
          <template v-if="tab==='Буквы'">
            <button class="review-button link-btn" @click="comparing=true;review?.showModal()">Сравнить с исходным почерком</button>
            <HandAlphabet v-model="workshop.letter" :hand="workshop.newHand" :text="sampleText"
              :drawings="workshop.drawings" :lines="workshop.lines"
              @editing="editing=$event" @choose="workshop.chooseLetter" @apply="workshop.changeNodes" @reset="workshop.chooseLetter('base')"/>
          </template>
          <template v-if="tab==='По примерам'">
            <HandComparison fixed :text="sampleText" :selection="false" :hand="workshop.base"
              :personal="workshop.newHand.personalForms" @change="workshop.chooseBasis"/>
            <button class="quiet back" @click="open('Стиль')">К параметрам</button>
          </template>
          <template v-if="tab==='По фото'">
            <h2>Подбор на устройстве</h2>
            <PhotoFit :fixed-text="sampleText" @choose="hand=>{workshop.chooseBasis(hand);open('Стиль')}"/>
          </template>
        </div>
      </section>
    </div>
    <ContourTrial ref="contours"/>
    <dialog ref="full" class="large-sheet" aria-label="Увеличенный образец">
      <div class="modal-title"><h2>Образец А5</h2><button class="quiet" autofocus @click="full?.close()">К настройкам</button></div>
      <p class="scroll-hint">Проведите по листу в сторону, чтобы увидеть всю строку.</p>
      <div v-if="result.card" class="magnifier" tabindex="0" @pointerup="rememberTouch" @click="pick" v-html="result.card.preview.outerHTML"></div>
    </dialog>
    <dialog ref="review" aria-label="Сравнение почерка" @close="comparing=false">
      <div class="modal-title"><h2>Проверка букв</h2><button class="quiet" autofocus @click="review?.close()">К буквам</button></div>
      <HandReview v-if="comparing" fixed :model-value="sampleText" :hand="workshop.newHand" :original="initial" @letter="inspect"/>
    </dialog>
    <dialog ref="resetDialog" class="reset" aria-labelledby="reset-title">
      <h2 id="reset-title">Начать пробу заново?</h2>
      <p>Удалятся только настройки и личные буквы этой пробы. Работы и почерки в студии сохранятся.</p>
      <div class="modal-title">
        <button class="quiet" autofocus @click="resetDialog?.close()">Отмена</button>
        <button class="danger-btn" @click="reset">Сбросить черновик</button>
      </div>
    </dialog>
  </div>
</template>

<style scoped src="./sample.css"></style>
