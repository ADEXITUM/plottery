<script setup lang="ts">
import {ref} from 'vue'
defineProps<{title:string;link?:boolean}>()
const popup=ref<HTMLDialogElement>()
</script>

<template>
  <button type="button" :class="link?'guide':'hint'" :aria-label="link?title:'Справка · '+title" @click="popup?.showModal()">{{link?title:'i'}}</button>
  <dialog ref="popup" class="help" :aria-label="title" @cancel.stop>
    <div><strong>{{title}}</strong><button class="dismiss" aria-label="Закрыть подсказку" @click="popup?.close()">×</button></div>
    <slot/>
  </dialog>
</template>

<style scoped>
.guide{margin-left:auto;font-size:.84rem;color:var(--accent);font-weight:600}
.hint{display:inline-grid;place-items:center;width:19px;height:19px;flex:none;padding:0;border-radius:50%;color:var(--muted);border:1px solid var(--line);font:bold 13px Georgia}
.hint:hover{color:var(--accent);border-color:currentColor}
.help{margin:auto;width:min(425px,90vw);padding:18px 22px 22px;border:1px solid var(--line);border-radius:16px;background:var(--surface);color:var(--text);font:400 .93rem/1.55 system-ui;text-align:left}
.help::backdrop{background:#0b162675}
.help>div{display:flex;align-items:center;justify-content:space-between;margin-bottom:8px}
.help :slotted(p+p){margin-top:10px}
</style>
