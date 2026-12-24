<script setup lang="ts">
import {computed,ref,watchEffect} from 'vue'
import Icon from '../components/Icon.vue'
import {useStudio} from '../data/store'
import {defaultText} from '../data/model'
import {engine} from '../handwriting/engine'
import {lectureLine,looksFormatted,parseLecture} from './lecture'
import type {Action} from './AddMaterial.vue'
import DocumentFiles from './DocumentFiles.vue'
import DocumentSample from './DocumentSample.vue'
import RiverScene from './RiverScene.vue'

defineProps<{readyToPrint:boolean}>()
const emit=defineEmits<{created:[];opened:[];resume:[];library:[];guide:[];print:[];choose:[action:Action]}>()
const draft=defineModel<string>('draft',{required:true})
const plain=defineModel<boolean>('plain',{required:true})
const busy=ref(false)
const pilot=import.meta.env.VITE_EDITION==='pro'
const store=useStudio(),doc=store.state.document
const greeting=ref<HTMLElement>(),problem=ref('')
const hasText=computed(()=>!!draft.value.trim())
const formatted=computed(()=>looksFormatted(draft.value))
const sample=computed(()=>{
  const start=draft.value.trim().slice(0,160)
  const text=formatted.value&&!plain.value?start.split('\n').map(lectureLine).join(' '):start
  return Array.from(text.replace(/\s+/g,' ')).slice(0,28).join('')||'Что напишем сегодня?'
})
watchEffect(()=>{
  const target=greeting.value
  if(!target)return
  const {page}=engine.render(sample.value,{...store.state.handwriting.hand,personalForms:store.activeDrawings})
  page.firstElementChild?.setAttribute('stroke','currentColor')
  target.replaceChildren(page)
},{flush:'post'})

const example=computed(()=>!store.state.user.onboarded&&store.library.documents.length===1&&
  doc.text===defaultText&&doc.title==='Письмо у реки'&&!doc.blocks.length)
const recent=computed(()=>{
  const ordered=[...store.library.documents].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
  const active=ordered.find(item=>item.id===doc.id)
  return active?[active,...ordered.filter(item=>item!==active).slice(0,2)]:ordered.slice(0,3)
})
const date=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric'})
function modified(value:string){
  const when=new Date(value)
  return when.toDateString()===new Date().toDateString()?'Сегодня':date.format(when)
}
async function run(work:()=>Promise<void>,done:()=>void,message:string){
  if(busy.value)return
  busy.value=true;problem.value=''
  try{await work()}catch{problem.value=message;return}
  finally{busy.value=false}
  done()
}
function open(id:string){
  if(id===doc.id){emit('resume');return}
  return run(()=>store.openSavedDocument(id),()=>emit('opened'),'Не удалось открыть документ. Попробуйте ещё раз.')
}
function start(action:Action){
  return run(()=>store.newDocument(),()=>emit('choose',action),'Не удалось создать документ. Проверьте свободное место.')
}
defineExpose({start,busy})
function create(){
  const text=hasText.value?draft.value:''
  let content
  try{content=formatted.value&&!plain.value?parseLecture(text):{text,blocks:[]}}
  catch(e){problem.value=e instanceof Error?e.message:'Проверьте разметку текста.';return}
  return run(()=>store.newDocument(content),()=>{
    draft.value='';plain.value=false
    emit('created')
  },'Не удалось сохранить документ. Скопируйте текст и проверьте свободное место. Можно повторить попытку.')
}
</script>

<template>
  <main class="studio-home" :aria-busy="busy">
    <section class="start" aria-label="Новый документ">
      <h1 class="welcome-sample" aria-label="Что напишем сегодня?">
        <span ref="greeting" aria-hidden="true"/>
        <svg v-if="!hasText" class="flourish" viewBox="0 0 166 13" aria-hidden="true">
          <path d="M2 11Q74 -2 163 5Q108 4 62 11" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
        </svg>
      </h1>
      <div class="composer">
        <textarea v-model="draft" aria-label="Ваш текст" placeholder="Напишите пару слов или вставьте целую лекцию…" rows="3" :disabled="busy"
          @input="problem=''" @keydown.ctrl.enter.prevent="create" @keydown.meta.enter.prevent="create"/>
        <label v-if="formatted" class="check"><input type="checkbox" v-model="plain" :disabled="busy">Оставить исходный текст без разбора разметки</label>
        <div class="actions">
          <button class="source" aria-label="Из PDF или Word" :disabled="busy" @click="start('document')">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11 11 20a6 6 0 0 1-8-9l9-9a4.4 4.4 0 0 1 6 6L9 17a2.2 2.2 0 0 1-3-3l8-8"/></svg>
            PDF и Word
          </button>
          <DocumentFiles label="Файл Plottery" :disabled="busy" @opened="emit('opened')"/>
          <button class="primary" :disabled="busy" :aria-label="hasText?'Открыть на листе':'Начать с чистого листа'" @click="create">
            {{hasText?'Открыть на листе':'Чистый лист'}}<Icon name="arrow"/>
          </button>
        </div>
      </div>
      <p v-if="problem||store.documentSaveError||store.saveError" role="alert" class="warning">{{problem||store.documentSaveError||store.saveError}}</p>
      <div class="shortcuts" role="group" aria-label="Начать с материала">
        <button :disabled="busy" @click="start('notes')"><Icon name="spark"/>Собрать конспект</button>
        <button :disabled="busy" @click="start('speech')"><Icon name="mic"/>Из записи</button>
        <button :disabled="busy" @click="start('generate')"><Icon name="pen"/>{{pilot?'Запрос для чата':'По теме с ИИ'}}</button>
      </div>
    </section>
    <section v-if="example" class="example" aria-label="Пример документа">
      <RiverScene/>
      <div class="intro">
        <h2>Письмо у реки</h2>
        <p>Откройте готовое письмо, чтобы попробовать разные почерки и посмотреть, как они выглядят на листе.</p>
        <div>
          <button :disabled="busy" @click="emit('resume')">Открыть пример <Icon name="arrow"/></button>
          <button v-if="readyToPrint" :disabled="busy" @click="emit('print')">К печати примера</button>
        </div>
      </div>
    </section>
    <section v-else class="recent">
      <header><h2>Продолжить работу</h2><button :disabled="busy" @click="emit('library')">Все документы <Icon name="arrow"/></button></header>
      <div class="works">
        <button v-for="item in recent" :key="item.id" :disabled="busy" @click="open(item.id)">
          <DocumentSample illustrated :records="item.records"/>
          <strong>{{item.records.document.title.trim()||item.records.document.text.trim().slice(0,100).split('\n')[0]||'Без названия'}}</strong>
          <time :datetime="item.updatedAt">{{modified(item.updatedAt)}}</time>
        </button>
      </div>
    </section>
    <footer>
      <button :disabled="busy" @click="emit('guide')"><Icon name="help"/>Как это работает</button>
      <a :href="pilot?'/studio/?sample':'?sample'" target="_blank" rel="noopener"><Icon name="pen"/>Проба почерка <Icon name="diagonal"/></a>
    </footer>
  </main>
</template>

<style scoped>
.studio-home{max-width:880px;width:calc(100% - 40px);padding:clamp(46px,8vh,100px) 0 32px;--ink:#2449ad;--highlight:#ffbb74}
:global(html[data-theme=tide] .studio-home){--ink:#b2d4ff;--highlight:#67dfca}
.start{max-width:760px;margin:auto}
.welcome-sample{position:relative;color:var(--ink);width:min(520px,94%);margin:0 auto 36px}
.welcome-sample span{display:block;transform:rotate(-1.5deg)}
.welcome-sample :deep(.page-svg){display:block;width:100%;height:clamp(54px,14vw,84px)}
.welcome-sample :deep(.page-svg>g){stroke-width:2.4}
.flourish{position:absolute;width:33%;bottom:2%;right:5%;color:var(--highlight);pointer-events:none}
.composer{padding:19px 19px 16px;background:var(--surface);border:1px solid var(--line);border-radius:23px;box-shadow:0 3px 5px #112c5c05,0 15px 42px -15px #122c6324;transition:border-color .2s,box-shadow .2s}
.composer:focus-within{border-color:var(--accent);box-shadow:0 0 0 3px var(--tint),0 12px 40px -12px #122c631c}
.composer textarea{display:block;padding:4px 6px;width:100%;border:0;outline:none;resize:none;background:transparent;font-size:1.08rem;line-height:1.55}
textarea::placeholder{color:var(--muted);opacity:.88}
.composer .check{font-size:.88rem;line-height:1.4;padding:8px 0}
.actions,.shortcuts,.intro>div,footer,.recent header{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.actions{gap:6px;margin-top:14px}
.actions :deep(>button.quiet),.source,.shortcuts button,.intro button,footer :is(button,a),.recent header button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:6px 9px;font-size:.9rem;color:var(--muted);font-weight:630;border-radius:10px;border:0;background:none;white-space:nowrap;text-decoration:none}
.actions :deep(>button.quiet:hover),.source:hover,.shortcuts button:hover,footer :is(button,a):hover,.recent header button:hover,.intro button:hover{color:var(--accent);background:var(--tint);filter:none}
.actions .primary{margin-left:auto;min-height:44px;border-radius:14px;padding-inline:18px;font-weight:720}
.shortcuts{justify-content:center;margin-top:19px}
.shortcuts button{border:1px solid var(--line);border-radius:30px;padding:9px 16px;color:var(--text);background:color-mix(in srgb,var(--surface) 65%,transparent)}
.shortcuts .icon{color:var(--accent)}
.shortcuts button:nth-child(2) .icon{color:light-dark(#047e77,#74dbc7)}
.shortcuts button:last-child .icon{color:light-dark(#8650c3,#c7abff)}
.warning{text-align:center;margin-top:12px}
.example,.recent{margin-top:clamp(42px,7.6vh,88px)}
.example{display:grid;grid-template-columns:37% auto;background:var(--surface);overflow:hidden;border:1px solid var(--line);border-radius:21px;box-shadow:var(--shadow)}
.example>svg{width:100%;height:100%;min-height:0;min-width:0}
.intro{padding:26px 36px;align-self:center}
.studio-home h2{font-size:1.38rem;letter-spacing:-.035em;font-weight:765}
.intro p{max-width:410px;margin:6px 0 12px;color:var(--muted);font-size:.95rem;line-height:1.6}
.intro>div{margin-left:-9px}
.intro button:first-child,.recent header button{color:var(--accent);font-weight:740}
.recent header{justify-content:space-between;margin-bottom:15px}
.works{display:grid;gap:18px;grid-template-columns:repeat(3,minmax(0,1fr))}
.works button{display:grid;min-width:0;padding:0 0 13px;text-align:left;background:var(--surface);border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:var(--shadow)}
.works button:hover{border-color:var(--accent);filter:none}
.works strong{margin:12px 16px 3px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-size:.98rem}
.works time{color:var(--muted);font-size:.81rem;margin-inline:16px}
.works button:nth-child(2) :deep(.sample){background:color-mix(in srgb,#f0b970 22%,var(--surface))}
.works button:nth-child(3) :deep(.sample){background:color-mix(in srgb,#57bea5 20%,var(--surface))}
footer{justify-content:center;margin-top:24px;gap:14px}
footer :is(button,a){font-size:.86rem}
footer .icon:last-child:not(:first-child){width:14px}
@media(prefers-reduced-motion:no-preference){
  .studio-home{animation:arrive .32s ease-out}
  @keyframes arrive{from{opacity:0}}
  .works button:hover,.shortcuts button:hover{transform:translateY(-2px)}
  .flourish{animation:underline .45s .15s ease-out backwards}
  @keyframes underline{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}
}
@media(max-width:740px){
  .studio-home{max-width:560px;padding-top:32px}
  .welcome-sample{margin-bottom:22px}
  .intro{padding:20px 24px}
  .example{display:block}
  .example>svg{display:block;height:145px}
  .works{grid-template-columns:1fr;gap:10px}
  .works button{grid-template-columns:104px minmax(0,1fr);grid-template-rows:1fr 1fr;align-items:center;padding:0}
  .works button :deep(.sample){grid-row:span 2;padding:10px 8px 0;height:84px;border:0}
  .works button :deep(.paper){height:80px}
  .works strong{align-self:end;margin-top:0}
  .works time{align-self:start}
  .shortcuts{gap:6px}
  .shortcuts button{font-size:.81rem;padding:8px 10px}
  .studio-home h2{font-size:1.15rem}
}
@media(max-width:520px){
  .studio-home{width:calc(100% - 28px)}
  .composer{padding:13px;border-radius:18px}
  .composer textarea{font-size:1rem}
  .actions{gap:0}
  .actions .primary{width:100%;margin-top:7px}
  .actions :deep(>button.quiet),.source{font-size:.85rem}
  .shortcuts{margin-top:13px}
  .example,.recent{margin-top:34px}
  .intro{padding:18px 20px}
  .intro p{font-size:.9rem;margin-bottom:8px}
  .intro>div{gap:0;margin-right:-9px}
  .intro button,footer :is(button,a),.recent header button{font-size:.82rem;padding:5px 7px;gap:4px}
  footer{gap:0;margin-top:15px}
}
</style>
