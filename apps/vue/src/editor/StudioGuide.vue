<script setup lang="ts">
const pilot=import.meta.env.VITE_EDITION==='pro'
import {computed,nextTick,onMounted,ref,watchEffect} from 'vue'
import {penOrigin} from '../plotter/instructions'
import Icon from '../components/Icon.vue'
import {engine} from '../handwriting/engine'
import {useStudio} from '../data/store'
import {lectureLine,looksFormatted,parseLecture} from './lecture'
import type {Action} from './AddMaterial.vue'
import DocumentFiles from './DocumentFiles.vue'

const store=useStudio()
const props=defineProps<{firstVisit:boolean;readyToPrint:boolean;choosingHandwriting:boolean}>()
const emit=defineEmits<{close:[];created:[];opened:[];paper:[];print:[];handwriting:[];choose:[action:Action]}>()
const steps=[
  {title:'Подготовьте текст',body:'Пишите на листе или выберите, с чего хотите начать. Все эти инструменты есть в меню «Добавить».',tip:''},
  {title:'Выберите бумагу',body:'Нажмите название бумаги под заголовком документа. Выберите отдельный лист, обычную тетрадь или тетрадь A4.',tip:'Для тетради укажите первую свободную сторону. Её замеры можно сохранить в «Мои тетради».'},
  {title:'Подключите плоттер',body:'Откройте «Печать на плоттере». Выберите USB-порт плоттера в Chrome или Edge на компьютере. '+penOrigin,tip:'Если нужен только файл, в редакторе откройте «Экспорт».'},
  {title:'Уложите бумагу и напечатайте страницу',body:'Мастер покажет, как расположить тетрадь или лист на столе. Подтвердите укладку. Можно показать первый штрих поднятой ручкой и затем запустить печать.',tip:'Дождитесь, когда ручка поднимется и припаркуется вверху справа. После этого можно перелистывать тетрадь.'}
]
const examples=[
  {name:'Конспект',action:'notes',label:'Собрать конспект',icon:'spark',body:'«Добавить» → «Умный конспект». Выберите файл или вставьте лекцию, укажите число страниц. Проверьте текст, рисунки и прогноз времени перед сохранением.'},
  {name:'PDF и Word',action:'document',label:'Открыть PDF или Word',icon:'pages',body:'«Добавить» → «PDF и Word». Нажмите на абзацы в нужном порядке. Повторный клик снимет выбор. На скане обведите текст в режиме «Скан в текст».'},
  {name:'Аудио',action:'speech',label:'Расшифровать запись',icon:'mic',body:'«Добавить» → «Речь в текст». Загрузите запись или включите микрофон. Расшифровка работает в браузере. Проверьте её перед вставкой.'},
  {name:'Схемы',action:'diagram',label:'Создать схему',icon:'diagram',body:'Для готового списка выделите строки и нажмите «Преобразовать». Для пустой схемы выберите «Добавить» → «Схема». Подписи и стрелки меняются в панели «Объекты».'}
] as const
const example=ref(0)
const step=defineModel<number>('step',{required:true})
const index=ref(props.firstVisit?-1:step.value),modal=ref<HTMLDialogElement>(),heading=ref<HTMLHeadingElement>()
async function turn(n:number,event:MouseEvent) {
  if(event.detail>1)return
  index.value=n
  step.value=Math.max(0,n)
  await nextTick()
  heading.value?.focus()
}
const greeting=ref<HTMLElement>(),draft=ref(''),plain=ref(false),busy=ref(false),problem=ref('')
const hasText=computed(()=>!!draft.value.trim())
const formatted=computed(()=>looksFormatted(draft.value))
const sample=computed(()=>{
  const start=draft.value.trim().slice(0,160)
  const text=formatted.value&&!plain.value?start.split('\n').map(lectureLine).join(' '):start
  return Array.from(text.replace(/\s+/g,' ')).slice(0,28).join('')||'Привет! Это Plottery.'
})
watchEffect(()=>{
  if(!greeting.value||index.value>=0)return
  const {page}=engine.render(sample.value,{...store.state.handwriting.hand,personalForms:store.activeDrawings})
  greeting.value.replaceChildren(page)
},{flush:'post'})
function close(){
  if(!busy.value&&(!hasText.value||window.confirm('Закрыть без сохранения введённого текста?')))emit('close')
}
const routes=[
  {id:'document',icon:'pages',name:'Из PDF или Word',hint:'Выберите текст, рисунки или скан'},
  {id:'speech',icon:'mic',name:'Из записи',hint:'Загрузите аудио или включите микрофон'},
  {id:'notes',icon:'spark',name:'Собрать конспект',hint:'Подберите объём под число страниц'},
  {id:'generate',icon:'pen',name:pilot?'Запрос для чата':'По теме с ИИ',hint:pilot?'Скопируйте запрос для другого чата':'Опишите, о чём написать лекцию'},
] as const
async function start(action:Action){
  if(busy.value)return
  if(hasText.value&&!window.confirm('Перейти без сохранения введённого текста?'))return
  if(!props.firstVisit){emit('choose',action);return}
  busy.value=true
  try{
    await store.newDocument()
    emit('choose',action)
  }catch{problem.value='Не удалось создать документ. Проверьте свободное место.'}
  finally{busy.value=false}
}
async function create(){
  if(busy.value)return
  problem.value=''
  const text=hasText.value?draft.value:''
  let content
  try{content=formatted.value&&!plain.value?parseLecture(text):{text,blocks:[]}}
  catch(e){problem.value=e instanceof Error?e.message:'Проверьте разметку текста.';return}
  busy.value=true
  try{
    await store.newDocument(content)
    emit('created')
  }catch{
    problem.value='Не удалось сохранить документ. Скопируйте текст и проверьте свободное место. Можно повторить попытку.'
  }finally{busy.value=false}
}
onMounted(()=>modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="studio-guide" :class="{covered:choosingHandwriting,welcome:index<0}" aria-labelledby="guide-title" @cancel.prevent="close">
    <div class="guide-top"><span id="guide-title">{{index<0?(pilot?'Студия Plottery Pro':'Добро пожаловать в Plottery'):'От текста до печати'}}</span><button class="dismiss" aria-label="Закрыть знакомство" :disabled="busy" @click="close">×</button></div>
    <div v-if="index>0" class="guide-illustration" aria-hidden="true">
      <svg viewBox="0 0 220 104" fill="none">
        <g v-if="index===1" stroke-linecap="round" stroke-linejoin="round">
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
      <div class="launch"><section>
      <div class="welcome-sample" aria-hidden="true"><div ref="greeting"></div></div>
      <h2 ref="heading" tabindex="-1">{{pilot?'Что напишем?':'Попробуйте свой текст'}}</h2>
      <textarea v-model="draft" aria-label="Ваш текст" placeholder="Напишите пару слов или вставьте целую лекцию" rows="3" :disabled="busy" @input="problem=''" @keydown.ctrl.enter.prevent="create" @keydown.meta.enter.prevent="create"/>
      <label v-if="formatted" class="check"><input type="checkbox" v-model="plain" :disabled="busy" @change="problem=''">Оставить исходный текст без разбора разметки</label>
      <p v-if="problem" role="alert" class="warning">{{problem}}</p>
      <div class="start-options">
        <button class="primary" autofocus :disabled="busy" @click="create"><Icon name="page"/>{{busy?'Сохраняем…':hasText?'Открыть на листе':'Начать с чистого листа'}}</button>
        <template v-if="!hasText">
          <button class="quiet" :disabled="busy" @click="close">Открыть пример</button>
          <DocumentFiles label="Файл Plottery" :disabled="busy" @opened="emit('opened')"/>
        </template>
      </div>
      <p v-if="hasText" class="guide-tip">Весь текст откроется в новом документе.</p>
      </section>
      <section class="routes">
        <h3>Начать с материала</h3>
        <button v-for="r in routes" :key="r.id" :disabled="busy" :aria-label="r.name" @click="start(r.id)">
          <Icon :name="r.icon"/><span>{{r.name}}<small>{{r.hint}}</small></span><Icon name="next"/>
        </button>
        <p>{{pilot?'Почерк можно подобрать по фото на вкладке «Текст». Бумагу и поля настройте перед печатью.':'Потом можно сменить почерк, выбрать бумагу и сохранить PDF или печатать на плоттере.'}}</p>
      </section></div>
      <footer v-if="!hasText&&!busy">
        <a class="link-btn" :href="pilot?'/studio/?sample':'?sample'" target="_blank" rel="noopener">Проба почерка ↗</a>
        <button class="link-btn" @click="turn(0,$event)">Как это работает</button>
        <button v-if="readyToPrint" class="link-btn" @click="emit('print')">К печати примера</button>
      </footer>
    </template>
    <template v-else>
    <div class="guide-progress"><span>Шаг {{index+1}} из {{steps.length}}</span><progress aria-label="Шаги знакомства" :value="index+1" :max="steps.length"/></div>
    <h2 ref="heading" tabindex="-1">{{steps[index].title}}</h2>
    <p>{{steps[index].body}}</p>
    <div v-if="index===0" class="examples">
      <div role="group" aria-label="Способы добавления">
        <button v-for="(item,i) in examples" :key="i" :aria-pressed="example===i" @click="example=i"><Icon :name="item.icon"/>{{item.name}}</button>
      </div>
      <p aria-live="polite">{{examples[example].body}}</p>
      <button class="quiet" @click="start(examples[example].action)">{{examples[example].label}}</button>
    </div>
    <p v-else class="guide-tip">{{steps[index].tip}}</p>
    <button v-if="index===1" class="link-btn" @click="emit('handwriting')">Попробовать другой почерк</button>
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
.studio-guide.welcome{width:min(824px,calc(100vw - 28px));margin-block-start:max(4dvh,50dvh - 320px)}
.launch{display:grid;grid-template-columns:1fr 1fr;gap:28px;align-items:start;margin-top:14px}
.launch section{min-width:0}

.routes{display:grid;gap:5px;padding:16px;border-radius:16px;background:var(--bg)}
.routes h3{font-size:1rem;padding:4px 8px}
.routes button{display:grid;grid-template-columns:auto 1fr auto;align-items:center;text-align:left;padding:10px 8px;gap:12px;border-radius:10px;color:var(--text);font-weight:600}
.routes button:hover,.routes button:focus-visible{background:var(--surface)}
.routes .icon{color:var(--accent)}
.routes small,.routes p{display:block;font-size:.8rem;color:var(--muted);font-weight:400;line-height:1.4}
.routes p{margin:5px 8px;border-top:1px solid var(--line);padding-top:10px}
@media(max-width:710px){.launch{grid-template-columns:1fr;gap:14px}.routes{padding:8px}.routes button{padding:5px 8px}.routes p{display:none}.studio-guide.welcome{width:min(460px,calc(100vw - 20px));margin-block-start:4dvh}}
.studio-guide.covered::backdrop {background:transparent}
.guide-top,.guide-progress,.studio-guide>footer {display:flex;align-items:center;justify-content:space-between;gap:12px}
.guide-top {font-size:.96rem;font-weight:720;letter-spacing:-.02em}
.routes button:hover .icon:last-child{transform:translateX(2px)}
.routes button .icon:last-child{width:15px;transition:transform .2s}
.welcome .routes{border:1px solid var(--line)}
.welcome .routes button{font-weight:670}
.welcome-sample {display:grid;place-items:center;overflow:hidden;margin:0 0 12px;height:clamp(94px,16dvh,134px);background:radial-gradient(var(--dot) .85px,transparent 1px) 0 0/14px 14px,var(--board);border-radius:12px}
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
.examples{margin:16px 0 10px;padding:10px;border:1px solid var(--line);border-radius:12px}
.examples>div{display:flex;gap:4px}
@media(max-width:480px){.examples>div{display:grid;grid-template-columns:1fr 1fr}}
.examples>.quiet{margin:10px 5px 3px;font-size:.86rem;color:var(--accent)}
.examples>div button{flex:1;display:grid;justify-items:center;gap:5px;font-weight:600;white-space:nowrap;font-size:.82rem;color:var(--muted);padding:8px 4px;border-radius:8px}
.examples [aria-pressed=true]{background:var(--tint);color:var(--accent)}
.examples p{margin:10px 5px 3px;color:var(--muted);font-size:.88rem}
.studio-guide h2 {margin:7px 0;font-size:1.42rem;line-height:1.2}
.studio-guide h2:focus {outline:0}
.studio-guide>p {font-size:.97rem;line-height:1.5}
.studio-guide .guide-tip {margin-top:12px;font-size:.87rem;color:var(--muted)}
.studio-guide>footer {margin-top:22px;padding-top:15px;border-top:1px solid var(--line)}
.studio-guide textarea{width:100%;resize:vertical;padding:12px 14px;font:inherit;font-size:1rem;line-height:1.45;border:1px solid var(--line);border-radius:10px;color:var(--text);background:var(--board)}
.studio-guide textarea:focus{outline:2px solid var(--accent);outline-offset:1px}
.studio-guide .check{margin-top:8px}
.studio-guide .check input{flex-shrink:0}
.start-options {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}
@media(max-width:480px){.studio-guide{padding:16px}.studio-guide h2{font-size:1.16rem}.welcome-sample{height:82px;margin:0 0 8px}.start-options .quiet{padding-inline:5px;font-size:.88rem}.studio-guide>footer{gap:4px;margin-top:12px;padding-top:10px}}
@media(max-height:620px) and (max-width:480px){.welcome-sample{height:74px;margin:6px 0}.studio-guide textarea{height:4.8em}.studio-guide>footer{margin-top:8px;padding-top:8px}}
.start-options .primary {grid-column:1/-1}
.studio-guide>footer {flex-wrap:wrap}
.studio-guide>footer a{text-decoration:none}
@media(max-width:480px){.welcome>footer .link-btn{font-size:.78rem;padding-inline:5px}.welcome>footer a{width:100%;min-height:36px}.welcome-sample{height:66px}.studio-guide.welcome>footer{padding-top:9px;margin-top:9px}}
</style>
