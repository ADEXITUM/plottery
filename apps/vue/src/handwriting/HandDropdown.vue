<script setup lang="ts">
import {computed,onBeforeUnmount,ref,shallowRef,useId} from 'vue'
import {personalForms,useStudio} from '../data/store'
import type {Records,SavedHand} from '../data/model'
import {placePopover} from '../components/floating'
import {engine} from './engine'

const emit=defineEmits<{apply:[handwriting:Records['handwriting']];settings:[]}>()
const store=useStudio(),id=useId()
const panel=ref<HTMLElement>(),trigger=ref<HTMLButtonElement>()
const hovering=shallowRef<SavedHand>(),open=ref(false)
const saved=computed(()=>[...store.library.hands].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)))
const name=computed(()=>store.activeSavedHand?.name??engine.families[store.state.handwriting.hand.family??'']?.name??engine.families.round.name)
function render(value:Records['handwriting']){
  return engine.render('Мой почерк',{...value.hand,personalForms:personalForms(value)}).page.outerHTML
}
const current=computed(()=>render(store.state.handwriting))
const preview=computed(()=>hovering.value?render(hovering.value.handwriting):current.value)
function position(){
  if(!trigger.value||!panel.value)return
  panel.value.style.width=trigger.value.offsetWidth+'px'
  placePopover(trigger.value,panel.value,'start')
}
defineExpose({openMenu(){
  trigger.value?.scrollIntoView({block:'center'})
  trigger.value?.focus({preventScroll:true})
  panel.value?.showPopover()
  position()
}})
function close(){
  panel.value?.hidePopover()
  hovering.value=undefined
}
function toggle(){
  open.value=!!panel.value?.matches(':popover-open')
  if(open.value)position()
  else hovering.value=undefined
}
function arrows(e:KeyboardEvent){
  const menu=panel.value
  if(!menu||!['ArrowDown','ArrowUp'].includes(e.key))return
  e.preventDefault()
  menu.showPopover()
  position()
  const items=Array.from(menu.querySelectorAll('button'))
  const at=items.indexOf(document.activeElement as HTMLButtonElement)
  items[at<0?(e.key==='ArrowDown'?0:items.length-1):(at+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus()
}
function scroll(e:Event){
  if(open.value&&e.target instanceof Node&&!panel.value?.contains(e.target))close()
}
window.addEventListener('scroll',scroll,true)
window.addEventListener('resize',close)
onBeforeUnmount(()=>{
  window.removeEventListener('scroll',scroll,true)
  window.removeEventListener('resize',close)
})
</script>

<template>
  <fieldset class="hand-field" @keydown="arrows">
    <legend>Почерк всего документа</legend>
    <button ref="trigger" class="hand-select" :popovertarget="id" :aria-expanded="open" :aria-label="'Выбрать почерк · '+name">
      <span class="hand-name">{{name}}
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      </span>
      <span class="hand-example" aria-hidden="true" v-html="current"/>
    </button>
    <div ref="panel" :id="id" popover="auto" class="hand-list" role="group" aria-label="Мои почерки" @toggle="toggle">
      <div class="hand-preview" aria-hidden="true" v-html="preview"/>
      <div v-if="saved.length" class="choices" @mouseleave="hovering=undefined">
        <button v-for="item in saved" :key="item.id" :aria-pressed="item.id===store.activeSavedHand?.id"
          @pointerenter="hovering=item" @focus="hovering=item" @blur="hovering=undefined" @click="close();emit('apply',{...item.handwriting,savedId:item.id})">
          <span>{{item.name}}<small v-if="item.author">{{item.author}}</small></span>
          <span v-if="item.id===store.activeSavedHand?.id" aria-hidden="true">✓</span>
        </button>
      </div>
      <p v-else class="meta">В настройках можно подобрать и сохранить свой почерк.</p>
      <div class="hand-actions">
        <button @click="close();emit('settings')"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M2 6h5m4 0h7M2 14h9m4 0h3"/><circle cx="9" cy="6" r="2"/><circle cx="13" cy="14" r="2"/></svg>Настройки почерка</button>
      </div>
    </div>
  </fieldset>
</template>

<style scoped>
.hand-select,.hand-list button{display:flex;align-items:center;gap:8px;min-height:38px;width:100%;text-align:left;padding:7px 10px;border-radius:8px;font-size:.9rem;color:var(--text)}
.hand-name,.choices button{justify-content:space-between}
.hand-select{display:block;padding:0;overflow:hidden;border:1px solid var(--line);font-weight:600;border-radius:10px}
.hand-name{display:flex;align-items:center;padding:9px 11px;gap:8px}
.hand-name svg{flex:none}
.hand-name,.choices span{overflow-wrap:anywhere}
.hand-select[aria-expanded=true]{border-color:var(--accent)}
.hand-example{display:grid;place-items:center;background:repeating-linear-gradient(0deg,#fafcff 0 19px,#dbe6fe 19px 20px);border-top:1px solid var(--line)}
.hand-example :deep(svg){display:block;width:86%;height:64px}
.hand-list{position:fixed;inset:auto;margin:0;max-width:calc(100vw - 20px);min-width:min(240px,calc(100vw - 20px));border:1px solid var(--line);background:var(--surface);color:var(--text);border-radius:13px;padding:7px;box-shadow:0 10px 36px #091b3630;overflow:auto}
.hand-list:popover-open{display:flex;flex-direction:column;gap:6px}
.hand-list .meta{margin:4px 8px}
.hand-preview{background:repeating-linear-gradient(0deg,#fafcff 0 19px,#dbe6fe 19px 20px);border-radius:8px;flex:none}
.hand-preview :deep(svg){display:block;width:100%;height:65px}
.choices{max-height:215px;min-height:44px;overflow:auto;overscroll-behavior:contain}
.choices small{display:block;font-size:.77rem;color:var(--muted)}
.hand-list button:is(:hover,:focus-visible,[aria-pressed=true]),.hand-select:hover{background:var(--tint);color:var(--accent)}
.hand-actions{border-top:1px solid var(--line);padding-top:4px}
.hand-actions button{font-weight:600;color:var(--accent)}
</style>
