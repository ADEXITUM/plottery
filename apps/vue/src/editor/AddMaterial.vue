<script setup lang="ts">
import {ref,onBeforeUnmount} from 'vue'
import Icon from '../components/Icon.vue'

const sources=[
  {id:'notes',icon:'spark',title:'Умный конспект',hint:'Подобрать объём по страницам'},
  {id:'document',icon:'pages',title:'PDF и Word',hint:'Абзацы, рисунки и сканы'},
  {id:'speech',icon:'mic',title:'Речь в текст',hint:'Аудиофайл или микрофон'},
  {id:'paste',icon:'clipboard',title:'Вставить текст',hint:'Из буфера · Ctrl+V'},
  {id:'text',icon:'page',title:'Текст лекции',hint:'Markdown и ответ из чата'},
  {id:'generate',icon:'pen',title:import.meta.env.VITE_EDITION==='pro'?'Запрос для чата':'Создать с ИИ',hint:'Лекция по вашей теме'}
] as const
const objects=[
  {id:'image',icon:'image',title:'Фото или картинка',hint:'Обвести контуры'},
  {id:'sketch',icon:'pen',title:'Рисунок',hint:'Нарисовать вручную'},
  {id:'diagram',icon:'diagram',title:'Схема',hint:'Узлы и стрелки'},
  {id:'table',icon:'table',title:'Таблица',hint:'Ячейки и заголовки'},
  {id:'graph',icon:'graph',title:'График',hint:'Построить по точкам'},
  {id:'fraction',icon:'fraction',title:'Дробь',hint:'Числитель и знаменатель'}
] as const
const groups=[{title:'Материалы',items:sources},{title:'Объекты',items:objects}]
export type Action=(typeof sources|typeof objects)[number]['id']
const emit=defineEmits<{choose:[action:Action]}>()
const menu=ref<HTMLElement>(),trigger=ref<HTMLButtonElement>(),opened=ref(false)
function position(){
  if(!trigger.value||!menu.value)return
  const box=trigger.value.getBoundingClientRect(),pop=menu.value
  const below=window.innerHeight-box.bottom-16,above=box.top-16
  const up=below<340&&above>below
  pop.style.maxHeight=Math.max(100,up?above:below)+'px'
  pop.style.left=Math.max(10,Math.min(box.left,window.innerWidth-pop.offsetWidth-10))+'px'
  pop.style.top=(up?box.top-pop.offsetHeight-7:box.bottom+7)+'px'
}
function toggle(){
  opened.value=!!menu.value?.matches(':popover-open')
  if(opened.value){
    position()
    window.addEventListener('resize',position)
    window.addEventListener('scroll',position,true)
  }else unlisten()
}
function unlisten(){
  window.removeEventListener('resize',position)
  window.removeEventListener('scroll',position,true)
}
onBeforeUnmount(unlisten)
function choose(id:Action){
  menu.value?.hidePopover()
  emit('choose',id)
}
</script>
<template>
  <button ref="trigger" class="add-button" popovertarget="add-material" :aria-expanded="opened" @mousedown.prevent>
    <svg class="icon" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 3v14M3 10h14"/></svg>Добавить
    <svg class="chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4"/></svg>
  </button>
  <div ref="menu" id="add-material" popover="auto" aria-label="Добавить на лист" @toggle="toggle">
    <div class="choices">
      <section v-for="group in groups" :key="group.title">
        <h3>{{group.title}}</h3>
        <button v-for="item in group.items" :key="item.id" :aria-label="item.title" :aria-describedby="'hint-'+item.id" @click="choose(item.id)">
          <Icon :name="item.icon"/>
          <span>{{item.title}}<small :id="'hint-'+item.id">{{item.hint}}</small></span>
        </button>
      </section>
    </div>
    <p><Icon name="help"/><span>Чтобы изменить часть текста, выделите её и нажмите <strong>«Преобразовать»</strong>. Оформление слов и абзацев — над листом. На узком экране часть команд в меню «Ещё».</span></p>
  </div>
</template>
<style scoped>
.add-button {display:inline-flex;align-items:center;gap:5px;padding:6px 11px;background:var(--tint);color:var(--accent);font-weight:620;font-size:.875rem;border-radius:8px;line-height:1.4}
.add-button:hover,.add-button[aria-expanded=true]{background:var(--btn);color:var(--btn-text)}
.add-button .icon{width:16px;height:16px;color:inherit}
.chevron{width:12px;height:12px;stroke:currentColor;fill:none;stroke-width:1.5;margin-left:2px}
[aria-expanded=true] .chevron{transform:rotate(180deg)}
#add-material{position:fixed;inset:auto;margin:0;padding:0;background:var(--surface);color:var(--text);border:1px solid var(--line);width:min(550px,100vw - 20px);border-radius:16px;box-shadow:0 12px 42px #08193226,0 2px 6px #0819320c;overscroll-behavior:contain;overflow:auto}
.choices{display:grid;grid-template-columns:1fr 1fr;padding:14px 4px}
section{min-width:0;padding:0 9px}
section+section{border-left:1px solid var(--line)}
h3{color:var(--muted);font-weight:600;font-size:.77rem;letter-spacing:.04em;margin:0 10px 8px;text-transform:uppercase}
.choices button{width:100%;border-radius:10px;display:flex;align-items:center;gap:12px;text-align:left;padding:10px;font-size:.94rem;line-height:1.35;font-weight:600}
.choices button:hover,.choices button:focus-visible{background:var(--tint);color:var(--accent)}
.choices .icon{color:var(--accent);width:21px;height:21px}
small{display:block;font-weight:400;color:var(--muted);margin-top:2px;font-size:.8rem}
p{display:flex;align-items:flex-start;gap:10px;border-top:1px solid var(--line);background:var(--bg);padding:14px 22px;color:var(--muted);font-size:.83rem}
p .icon{margin-top:1px}
strong{color:var(--text)}
@media(max-width:540px){
  .add-button{padding:6px 8px;font-size:.82rem}
  .choices{padding:12px 2px}
  section{padding:0 4px}
  .choices button{font-size:.84rem;padding:8px 6px;gap:6px;align-items:flex-start}
  .choices .icon{width:16px;height:16px;margin-top:1px}
  h3{font-size:.69rem;margin-left:6px}
  small{font-size:.74rem}
  p{padding:12px}
}
@media(max-width:360px){.choices{grid-template-columns:1fr}section+section{border-left:none;border-top:1px solid var(--line);padding-top:10px}}
</style>
