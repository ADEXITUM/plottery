<script setup lang="ts">
import {onBeforeUnmount,ref,useId} from 'vue'
import {placePopover} from '../../components/floating'
defineProps<{title:string;link?:boolean}>()
const popup=ref<HTMLDialogElement>(),trigger=ref<HTMLButtonElement>(),tip=ref<HTMLElement>()
const id=useId()
let timer:ReturnType<typeof setTimeout>
function hide(){
  clearTimeout(timer)
  tip.value?.hidePopover()
  window.removeEventListener('scroll',onScroll,true)
  window.removeEventListener('resize',hide)
}
function onScroll(e:Event){if(e.target!==tip.value)hide()}
function keep(){clearTimeout(timer)}
function later(e:PointerEvent){
  if(e.pointerType!=='touch'){clearTimeout(timer);timer=setTimeout(hide,140)}
}
function show(){
  clearTimeout(timer)
  if(!tip.value||!trigger.value)return
  tip.value.showPopover()
  placePopover(trigger.value,tip.value)
  window.addEventListener('scroll',onScroll,true)
  window.addEventListener('resize',hide)
}
onBeforeUnmount(hide)
</script>

<template>
  <template v-if="link">
    <button type="button" class="guide" :aria-label="title" @click="popup?.showModal()">{{title}}</button>
    <dialog ref="popup" class="help" :aria-label="title" @cancel.stop>
      <div><strong>{{title}}</strong><button class="dismiss" aria-label="Закрыть подсказку" @click="popup?.close()">×</button></div>
      <slot/>
    </dialog>
  </template>
  <template v-else>
    <button ref="trigger" type="button" class="hint" :aria-label="'Справка · '+title" :aria-describedby="id"
      @pointerenter="show" @pointerleave="later" @focus="show" @blur="hide" @click="show">i</button>
    <div ref="tip" :id="id" popover="auto" role="tooltip" class="tip" @pointerenter="keep" @pointerleave="later" @toggle="!tip?.matches(':popover-open')&&hide()">
      <slot/>
    </div>
  </template>
</template>

<style scoped>
.tip{position:fixed;inset:auto;margin:0;width:min(312px,calc(100vw - 20px));border-radius:12px;box-shadow:0 8px 30px #08132133;border:1px solid var(--line);background:var(--surface);color:var(--text);padding:12px 14px;font:400 .85rem/1.48 system-ui;text-align:left;overflow:auto}
.tip :slotted(p){margin:0}
.tip :slotted(p+p){margin-top:8px}
.guide{margin-left:auto;font-size:.84rem;color:var(--accent);font-weight:600}
.hint{display:inline-grid;place-items:center;width:19px;height:19px;flex:none;padding:0;border-radius:50%;color:var(--muted);border:1px solid var(--line);font:bold 13px Georgia}
.hint:hover{color:var(--accent);border-color:currentColor}
.help{margin:auto;width:min(425px,90vw);padding:18px 22px 22px;border:1px solid var(--line);border-radius:16px;background:var(--surface);color:var(--text);font:400 .93rem/1.55 system-ui;text-align:left}
.help::backdrop{background:#0b162675}
.help>div{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.help :slotted(p+p){margin-top:10px}
</style>
