<script setup lang="ts">
import {ref,onMounted,watch} from 'vue'
import {useStudio} from '../data/store'
import {engine} from './engine'
import type {Hand,Notebook} from '../data/model'
import embeddedStyles from './embedded.scss?inline'

export type ProfileView='profile'|'guide'|'alphabet'|'notebook'
const props=defineProps<{initial:ProfileView}>()
const emit=defineEmits<{close:[];tour:[]}>()
const store=useStudio(), user=store.state.user, hand=store.state.handwriting
const view=ref(props.initial), modal=ref<HTMLDialogElement>(),frame=ref<HTMLIFrameElement>()
const loading=ref(false), failure=ref('')
const labels={profile:'Мой профиль',guide:'Подбор почерка',alphabet:'Буквы и параметры',notebook:'Свои штрихи'}
const bridge={
  useDrawing(char:string) { hand.libraryOnly=hand.libraryOnly?.filter(c=>c!==char) },
  drawingsFor(forms:Hand['forms']) {
    const active={...store.activeDrawings}
    for(const c of Object.keys(active)) {
      if(forms[c]?.length && JSON.stringify(forms[c])!==JSON.stringify(hand.hand.forms[c])) delete active[c]
    }
    return active
  },
  getItem(key:string) {
    if(key==='roscherk.experiment.v1') return JSON.stringify(hand.hand)
    if(key==='roscherk.notebook.v1') return JSON.stringify(hand.notebook)
    if(key.startsWith('roscherk.passages.v1.')) return String(hand.passages[key.endsWith('.en')?'en':'ru'])
    return null
  },
  setItem(key:string,value:string) {
    if(key==='roscherk.experiment.v1') {
      const next=JSON.parse(value) as Hand
      const libraryOnly=new Set(hand.libraryOnly)
      for(const c of Object.keys(hand.notebook.letters)) {
        if(next.forms[c]?.length && JSON.stringify(next.forms[c])!==JSON.stringify(hand.hand.forms[c])) libraryOnly.add(c)
      }
      hand.libraryOnly=[...libraryOnly];hand.hand=next
    }
    if(key==='roscherk.notebook.v1') hand.notebook=JSON.parse(value) as Notebook
    if(key.startsWith('roscherk.passages.v1.')) hand.passages[key.endsWith('.en')?'en':'ru']=Number(value)||0
  }
}
// Keep the pointer editor and the guided comparison in an isolated document:
// they own SVG hit testing, native dialogs and an independent undo history.
watch(frame,async target=>{
  if(!target) return
  loading.value=true; failure.value=''
  try {
    const {default:html}=await import('./workshop')
    if(frame.value!==target) return
    Object.assign(target,{plotteryStorage:bridge})
    const embedded='<style>'+embeddedStyles+'</style>'
    target.srcdoc=html.replace('</head>',embedded+'</head>')
  } catch { failure.value='Не удалось открыть настройки.'; loading.value=false }
})
function loaded() {
  const doc=frame.value?.contentDocument
  if(!doc?.getElementById('workshop')) return
  doc.documentElement.dataset.theme=user.theme
  loading.value=false
  const id=view.value==='guide'?'guide':view.value==='notebook'?'notebook':''
  if(id) {
    doc.getElementById(id)?.addEventListener('close',()=>{view.value='profile'},{once:true})
    doc.getElementById('start-'+id)?.click()
  }
}
onMounted(()=>modal.value?.showModal())
</script>
<template>
  <dialog ref="modal" class="profile-modal" :class="{wide:view!=='profile'}" @cancel.prevent="emit('close')">
    <header class="modal-head"><h2>{{labels[view]}}</h2><button class="icon-button" aria-label="Закрыть профиль" @click="emit('close')">×</button></header>
    <template v-if="view==='profile'">
      <label class="field">Имя<input v-model="user.name" maxlength="80" placeholder="Как к вам обращаться"></label>
      <p class="muted">Профиль хранится в этом браузере.</p>
      <h3>Мой почерк</h3>
      <p>{{engine.families[hand.hand.family || 'round']?.name}} · Выбрано символов: {{Object.keys(hand.hand.forms).length}}</p>
      <p v-if="Object.keys(hand.notebook.letters).length">Собственные знаки: {{Object.keys(hand.notebook.letters).join(' ')}}</p>
      <div class="profile-actions"><button class="primary" @click="view='guide'">Подобрать почерк</button>
        <button @click="view='alphabet'">Буквы и параметры</button><button @click="view='notebook'">Написать свои штрихи</button></div>
      <button class="link-btn" @click="emit('tour')">Повторить знакомство со студией</button>
    </template>
    <template v-else>
      <p v-if="loading" role="status">Открываем настройки…</p><p v-if="failure" role="alert">{{failure}}</p>
      <iframe :key="view" ref="frame" :title="labels[view]" @load="loaded"></iframe>
      <button class="link-btn" @click="view='profile'">Вернуться в профиль</button>
    </template>
  </dialog>
</template>
