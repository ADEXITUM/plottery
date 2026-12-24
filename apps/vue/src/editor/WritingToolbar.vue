<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,useId} from 'vue'
import Icon from '../components/Icon.vue'
import {placePopover} from '../components/floating'
import type {Alignment,ParagraphStyle} from '../data/model'
import AddMaterial,{type Action} from './AddMaterial.vue'

const props=defineProps<{
  canUndo:boolean;canRedo:boolean;heading:boolean;indent:number;alignment:Alignment
  underline:boolean;accent:boolean;list:'bullet'|'number'|undefined;transform:boolean;start:boolean
}>()
const emit=defineEmits<{
  history:[redo:boolean];format:[value:ParagraphStyle];align:[value:Alignment];ink:[kind:'underline'|'accent']
  list:[numbered:boolean];choose:[action:Action];transform:[];start:[]
}>()

const alignments=[
  {id:'left',name:'По левому краю',lines:'M3 4h14M3 8h9M3 12h14M3 16h7'},
  {id:'center',name:'По центру',lines:'M3 4h14M5.5 8h9M3 12h14M6.5 16h7'},
  {id:'right',name:'По правому краю',lines:'M3 4h14M8 8h9M3 12h14M10 16h7'},
  {id:'justify',name:'По ширине',lines:'M3 4h14M3 8h14M3 12h14M3 16h14'},
] as const
const groups=computed(()=>[
  [
    {name:'Подчеркнуть',lines:'M5 3v6a5 5 0 0 0 10 0V3M3 18h14',active:props.underline,run:()=>emit('ink','underline')},
    {name:'Цветной акцент',color:true,lines:'M5 13l5-11 5 11M7 10h6',active:props.accent,run:()=>emit('ink','accent')},
  ],
  alignments.map(a=>({...a,active:a.id===props.alignment,run:()=>emit('align',a.id)})),
  [
    {name:'Список',lines:'M7 4h10M7 10h10M7 16h10M3 4h.3M3 10h.3M3 16h.3',active:props.list==='bullet',run:()=>emit('list',false)},
    {name:'Нумерация',lines:'M8 5h9M8 10h9M8 15h9M2 4l1.5-1v4M2 12q2.8-2 2.4.5L2 16h3',active:props.list==='number',run:()=>emit('list',true)},
  ],
])
const bar=ref<HTMLElement>(),width=ref(0)
const panelId=useId()
const popup=ref<HTMLElement>(),menu=ref<'style'|'more'|'indent'>()
const styleName=computed(()=>props.heading?'Заголовок':'Обычный текст')
const contextLabel=computed(()=>props.transform?'Преобразовать':'Писать на листе')
// Measure the sheet column, which can be narrower on a laptop than on a tablet.
const contextText=computed(()=>width.value>=836)
// Reserve the contextual action so selecting text never hides the ink tools.
const available=computed(()=>width.value-(contextText.value?150:36))
const compactStyle=computed(()=>available.value<520)
const inlineCount=computed(()=>{
  if(available.value>=670)return 3
  if(available.value>=596)return 2
  // Keep the two ink actions within reach when the compact buttons fit.
  return available.value>=(width.value<=410?306:365)?1:0
})
const inline=computed(()=>groups.value.slice(0,inlineCount.value))
const extra=computed(()=>groups.value.slice(inlineCount.value).flat())

let observer:ResizeObserver
function close(){
  if(popup.value?.matches(':popover-open'))popup.value.hidePopover()
  menu.value=undefined
}
function toggle(event:MouseEvent,kind:NonNullable<typeof menu.value>){
  const panel=popup.value!
  if(menu.value===kind&&panel.matches(':popover-open')){close();return}
  menu.value=kind
  if(!panel.matches(':popover-open'))panel.showPopover()
  const anchor=event.currentTarget as HTMLButtonElement
  nextTick(()=>{
    if(!panel.matches(':popover-open'))return
    placePopover(anchor,panel)
    if(!event.detail)panel.querySelector('button')?.focus({preventScroll:true})
  })
}
function scroll(event:Event){
  if(menu.value&&!popup.value?.contains(event.target as Node))close()
}
onMounted(()=>{
  observer=new ResizeObserver(([entry])=>{width.value=entry.contentRect.width;close()})
  observer.observe(bar.value!)
  window.addEventListener('scroll',scroll,true)
})
onBeforeUnmount(()=>{observer.disconnect();window.removeEventListener('scroll',scroll,true)})
</script>
<template>
  <div ref="bar" class="writing-toolbar" role="group" aria-label="Оформление текста" @mousedown.prevent>
    <div class="tools" role="group" aria-label="История правок">
      <button :disabled="!canUndo" aria-label="Отменить правку" title="Отменить · Ctrl+Z" aria-keyshortcuts="Control+Z Meta+Z" @click="emit('history',false)"><Icon name="undo"/></button>
      <button :disabled="!canRedo" aria-label="Повторить правку" title="Повторить · Ctrl+Y" aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" @click="emit('history',true)"><Icon name="redo"/></button>
    </div>
    <button class="paragraph-style" :class="{short:compactStyle}" :aria-label="'Стиль абзаца · '+styleName" :title="styleName" :popovertarget="panelId" :aria-expanded="menu==='style'" @click.prevent="toggle($event,'style')">
      {{compactStyle?(heading?'H':'Aa'):styleName}}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 8 5 5 5-5"/></svg>
    </button>
    <div v-for="(group,i) in inline" :key="i" class="tools">
      <button v-for="item in group" :key="item.name" :aria-label="item.name" :title="'color' in item?'Цветной акцент на экране и в файле. Плоттер пишет установленной ручкой.':item.name" :aria-pressed="item.active" @click="item.run">
        <svg viewBox="0 0 20 20" aria-hidden="true"><path :d="item.lines"/><path v-if="'color' in item" d="M4 17h12" stroke="#c44555" stroke-width="3"/></svg>
      </button>
    </div>
    <button v-if="extra.length" aria-label="Ещё" title="Ещё" :popovertarget="panelId" :aria-expanded="menu==='more'" @click.prevent="toggle($event,'more')">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10h.1M10 10h.1M16 10h.1" stroke-width="3"/></svg>
    </button>
    <button v-else title="Отступ" aria-label="Отступ" :popovertarget="panelId" :aria-expanded="menu==='indent'" :aria-pressed="!!indent" @click.prevent="toggle($event,'indent')">
      <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4h14M10 8h7M10 12h7M3 16h14M3 8l3 2-3 2"/></svg>
    </button>
    <div ref="popup" :id="panelId" popover="auto" class="format-menu" @toggle="!popup?.matches(':popover-open')&&close()" @click="close">
      <template v-if="menu==='style'">
        <button v-for="(name,i) in ['Обычный текст','Заголовок']" :key="name" :aria-pressed="heading===!!i" @click="emit('format',{heading:!!i})">{{name}}</button>
      </template>
      <template v-else-if="menu">
        <template v-if="menu==='more'">
          <button v-for="item in extra" :key="item.name" :aria-pressed="item.active" @click="item.run">
            <svg viewBox="0 0 20 20" aria-hidden="true"><path :d="item.lines"/><path v-if="'color' in item" d="M4 17h12" stroke="#c44555" stroke-width="3"/></svg>{{item.name}}
          </button>
        </template>
        <strong>Отступ</strong>
        <div class="indent">
          <button v-for="n in [0,1,2,3]" :key="n" :aria-pressed="indent===n" @click="emit('format',{indent:n})">{{n?n*6+' мм':'Нет'}}</button>
        </div>
      </template>
    </div>
    <button v-if="transform||start" class="context" :title="contextLabel" :aria-label="contextLabel" @click="transform?emit('transform'):emit('start')">
      <Icon :name="transform?'spark':'pen'"/><span v-if="contextText">{{contextLabel}}</span>
    </button>
    <AddMaterial @choose="emit('choose',$event)"/>
  </div>
</template>
<style scoped>
.writing-toolbar{display:flex;overflow:clip;align-items:center;gap:4px;padding:8px;border-bottom:1px solid var(--line);color:var(--muted)}
.tools{display:flex;align-items:center}
.tools+.tools,.paragraph-style+.tools{border-left:1px solid var(--line);padding-left:4px}
button{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:none;white-space:nowrap;min-width:32px;min-height:34px;padding:0 5px;font-size:.86rem;font-weight:600;border-radius:7px}
button:enabled:is(:hover,[aria-pressed=true],[aria-expanded=true]){background:var(--tint);color:var(--accent)}
svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.65;stroke-linejoin:round;stroke-linecap:round}
.paragraph-style{width:144px;padding-inline:9px;justify-content:space-between;color:var(--text);border:1px solid var(--line)}
.paragraph-style.short{width:48px;padding-inline:6px;gap:2px}
.paragraph-style svg{width:14px}
.context{color:var(--accent)}
.writing-toolbar :deep(.add-button){margin-left:auto;flex:none;min-height:34px}
.format-menu{position:fixed;inset:auto;margin:0;padding:6px;max-width:calc(100vw - 20px);border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 28px #08193226;background:var(--surface);color:var(--text);overflow:auto;overscroll-behavior:contain}
.format-menu>button{width:100%;min-width:158px;display:flex;justify-content:flex-start;gap:10px;padding:0 10px}
.format-menu strong{display:block;font-size:.78rem;color:var(--muted);margin:6px 9px}
.indent{display:flex;gap:3px}
.indent button{font-size:.8rem;min-width:42px;padding:0 6px}
@media(max-width:460px){
  .writing-toolbar{padding-inline:5px;gap:2px}
  button{min-width:30px}
  .writing-toolbar :deep(.add-button){padding-inline:6px}
  .writing-toolbar :deep(.add-button .chevron){display:none}
}
</style>
