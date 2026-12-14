<script setup lang="ts">
import {nextTick,onMounted,ref} from 'vue'
import {penOrigin} from '../plotter/instructions'
import Icon from '../components/Icon.vue'
import {engine} from '../handwriting/engine'
import {useStudio} from '../data/store'
import DocumentFiles from './DocumentFiles.vue'

const store=useStudio()
const props=defineProps<{firstVisit:boolean;readyToPrint:boolean;choosingHandwriting:boolean}>()
const emit=defineEmits<{close:[];create:[];opened:[];paper:[];print:[];handwriting:[]}>()
const steps=[
  {title:'Подготовьте текст',body:'Нажмите на лист и напишите или вставьте текст. Во вкладке «Текст» выберите размер почерка. Редактор сразу покажет переносы и количество страниц.',tip:'Работа сохраняется автоматически и появится в «Моих документах».'},
  {title:'Выберите бумагу',body:'Нажмите название бумаги под заголовком документа. Выберите отдельный лист, обычную тетрадь или тетрадь A4.',tip:'Для тетради укажите первую свободную сторону. Её замеры можно сохранить в «Мои тетради».'},
  {title:'Подключите плоттер',body:'Откройте «Печать на плоттере». Выберите «Плоттер USB» и порт. '+penOrigin,tip:'Для пробы без USB выберите «Симулятор». Если нужен только файл, в редакторе откройте «Экспорт».'},
  {title:'Уложите бумагу и напечатайте страницу',body:'Мастер покажет, как расположить тетрадь или лист на столе. Подтвердите укладку. Можно показать первый штрих поднятой ручкой и затем запустить печать.',tip:'Дождитесь, когда ручка поднимется и припаркуется вверху справа. После этого можно перелистывать тетрадь.'}
]
const step=defineModel<number>('step',{required:true})
const index=ref(props.firstVisit?-1:step.value),modal=ref<HTMLDialogElement>(),heading=ref<HTMLHeadingElement>()
async function turn(n:number,event:MouseEvent) {
  if(event.detail>1)return
  index.value=n
  step.value=Math.max(0,n)
  await nextTick()
  heading.value?.focus()
}
const greeting=ref<HTMLElement>()
onMounted(()=>{
  if(greeting.value){
    const {page}=engine.render('Привет! Это Plottery.',{...store.state.handwriting.hand,personalForms:store.activeDrawings})
    greeting.value.replaceChildren(page)
  }
  modal.value?.showModal()
})
</script>

<template>
  <dialog ref="modal" class="studio-guide" :class="{covered:choosingHandwriting}" aria-labelledby="guide-title" @cancel.prevent="emit('close')">
    <div class="guide-top"><span id="guide-title">{{index<0?'Добро пожаловать в Plottery':'От текста до печати'}}</span><button class="dismiss" aria-label="Закрыть знакомство" @click="emit('close')">×</button></div>
    <div v-if="firstVisit" v-show="index<0" class="welcome-sample" aria-hidden="true">
      <div ref="greeting"></div>
    </div>
    <div v-if="index>=0" class="guide-illustration" aria-hidden="true">
      <svg viewBox="0 0 220 104" fill="none">
        <g v-if="index<=0" stroke-linecap="round" stroke-linejoin="round">
          <rect x="42" y="11" width="133" height="83" rx="4" class="guide-paper"/>
          <path d="M53 38h111M53 58h111M53 78h111" class="guide-rule"/>
          <path d="M64 58Q77 38 83 24Q85 22 82 35L77 58Q84 43 89 40Q92 40 88 54Q87 58 91 53Q101 38 106 37Q108 39 104 53Q103 58 108 54Q117 42 120 47Q122 52 114 56Q111 57 113 51Q119 42 122 46L120 55Q121 58 126 53Q132 47 133 46L130 55Q137 44 140 46Q143 47 138 54Q138 58 144 53" class="guide-ink"/>
          <path d="M57 17v70" class="guide-margin"/>
        </g>
        <g v-else-if="index===1" stroke-linecap="round" stroke-linejoin="round">
          <path d="M26 18q38-9 83 0v71q-37-9-83 0z M109 18q40-9 83 0v71q-41-9-83 0z" class="guide-paper"/>
          <path d="M32 35q34-6 70 0m-70 15q34-6 70 0m-70 15q34-6 70 0m15-30q32-6 67 0m-67 15q32-6 67 0m-67 15q32-6 67 0" class="guide-rule"/>
          <path d="M43 17v67m131-67v67" class="guide-margin"/>
          <path d="m137 50 7 7 14-18" class="guide-ink"/>
        </g>
        <g v-else stroke-linecap="round" stroke-linejoin="round">
          <rect x="37" y="9" width="145" height="86" rx="4" class="guide-paper"/>
          <path d="M49 13v77M60 78V30h94v48H60m0-23h94" class="guide-rule"/>
          <path d="M44 19h127" class="guide-rail"/>
          <rect x="159" y="12" width="16" height="12" rx="2" class="guide-carriage"/>
          <path d="M167 24v6l-2 3" class="guide-ink"/>
          <g v-if="index===3">
            <path d="M161 36l-22 27H87" class="guide-travel"/>
            <path d="m81 63 5-3m-5 3 5 3" class="guide-ink"/>
          </g>
        </g>
      </svg>
    </div>
    <template v-if="index<0">
      <h2 ref="heading" tabindex="-1">С чего начнём?</h2>
      <p>Пишите прямо на листе или вставьте готовый текст. Рукопись можно сохранить в PDF или напечатать на плоттере.</p>
      <div class="start-options">
        <button class="primary" autofocus @click="emit('create')"><Icon name="page"/>Начать с чистого листа</button>
        <button class="quiet" @click="emit('close')">Открыть пример</button>
        <DocumentFiles @opened="emit('opened')"/>
      </div>
      <p class="guide-tip">Работы сохраняются автоматически в разделе «Мои документы» на этом устройстве.</p>
      <footer>
        <button class="link-btn" @click="turn(0,$event)">Как это работает</button>
        <button v-if="readyToPrint" class="link-btn" @click="emit('print')">К печати примера</button>
      </footer>
    </template>
    <template v-else>
    <div class="guide-progress"><span>Шаг {{index+1}} из {{steps.length}}</span><progress aria-label="Шаги знакомства" :value="index+1" :max="steps.length"/></div>
    <h2 ref="heading" tabindex="-1">{{steps[index].title}}</h2>
    <p>{{steps[index].body}}</p>
    <p class="guide-tip">{{steps[index].tip}}</p>
    <button v-if="index===0" class="link-btn" @click="emit('handwriting')">Попробовать другой почерк</button>
    <footer>
      <button v-if="index||firstVisit" class="quiet" @click="turn(index-1,$event)"><Icon name="back"/>Назад</button>
      <button v-else class="link-btn" @click="emit('close')">К редактору</button>
      <button v-if="index+1<steps.length" class="primary" @click="turn(index+1,$event)">Дальше<Icon name="next"/></button>
      <button v-else-if="readyToPrint" class="primary" @click="if($event.detail<=1){step=0;emit('print')}">Перейти к печати<Icon name="next"/></button>
      <button v-else class="primary" @click="if($event.detail<=1){step=0;emit('paper')}">Выбрать бумагу<Icon name="next"/></button>
    </footer>
    </template>
  </dialog>
</template>

<style scoped>
.studio-guide {width:min(450px,calc(100vw - 28px));max-height:92dvh;overflow:auto;margin:auto;padding:24px;border:1px solid var(--line);border-radius:18px;background:var(--surface);color:var(--text)}
.studio-guide::backdrop {background:#10212da6}
.studio-guide.covered {opacity:0}
.studio-guide.covered::backdrop {background:transparent}
.guide-top,.guide-progress,.studio-guide>footer {display:flex;align-items:center;justify-content:space-between;gap:12px}
.guide-top {font-size:.92rem;font-weight:650}
.welcome-sample {display:grid;place-items:center;overflow:hidden;margin:16px 0 20px;height:clamp(94px,19dvh,148px);background:radial-gradient(var(--dot) .85px,transparent 1px) 0 0/14px 14px,var(--board);border-radius:12px}
.welcome-sample>div {width:83%;transform:rotate(-4deg);padding:8px 0 8px 5%;border-radius:4px;box-shadow:0 5px 14px #0c284e22;background:linear-gradient(90deg,transparent 8%,#faadb4 8% calc(8% + 1px),transparent calc(8% + 1px)),repeating-linear-gradient(#fffefa 0 21px,#d3e3f7 21px 22px)}
.welcome-sample :deep(svg) {display:block;width:100%;height:clamp(48px,10dvh,76px)}
.guide-illustration {margin:16px 0 18px;background:var(--board);border:1px solid var(--line);border-radius:12px}
.guide-illustration svg {display:block;width:100%;height:clamp(90px,15dvh,132px)}
.guide-paper {fill:var(--surface);stroke:var(--muted);stroke-width:1.2}
.guide-rule {stroke:var(--line);stroke-width:1.3}
.guide-margin {stroke:#d46b79;stroke-width:1.3}
.guide-ink {stroke:var(--accent);stroke-width:2.4}
.guide-rail {stroke:var(--muted);stroke-width:2}
.guide-carriage {fill:var(--tint);stroke:var(--accent);stroke-width:1.5}
.guide-travel {stroke:var(--accent);stroke-width:1.5;stroke-dasharray:3 4}
.guide-progress {justify-content:flex-start;font-size:.79rem;color:var(--muted)}
.guide-progress progress {width:66px;height:4px;accent-color:var(--accent)}
.studio-guide h2 {margin:7px 0;font-size:1.42rem;line-height:1.2}
.studio-guide h2:focus {outline:0}
.studio-guide>p {font-size:.97rem;line-height:1.5}
.studio-guide .guide-tip {margin-top:12px;font-size:.87rem;color:var(--muted)}
.studio-guide>footer {margin-top:22px;padding-top:15px;border-top:1px solid var(--line)}
.start-options {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,162px),1fr));gap:8px;margin-top:20px}
.start-options .primary {grid-column:1/-1}
.studio-guide>footer {flex-wrap:wrap}
</style>
