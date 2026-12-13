<script setup lang="ts">
import {ref,onMounted,watch} from 'vue'
import {useStudio} from '../data/store'
import Icon from '../components/Icon.vue'
import type {Hand,Notebook} from '../data/model'
import embeddedStyles from './embedded.scss?inline'

export type ProfileView='profile'|'alphabet'|'notebook'
const props=defineProps<{initial:ProfileView}>()
const emit=defineEmits<{close:[];tour:[];handwriting:[];documents:[]}>()
const store=useStudio(), user=store.state.user, hand=store.state.handwriting
const view=ref(props.initial), modal=ref<HTMLDialogElement>(),frame=ref<HTMLIFrameElement>()
const loading=ref(false), failure=ref('')
const labels={profile:'Мой профиль',alphabet:'Буквы и параметры',notebook:'Свои штрихи'}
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
  if(view.value==='notebook') {
    doc.getElementById('notebook')?.addEventListener('close',()=>emit('close'),{once:true})
    doc.getElementById('start-notebook')?.click()
  }
}
onMounted(()=>modal.value?.showModal())
</script>
<template>
  <dialog ref="modal" class="profile-modal" :aria-label="labels[view]" :class="{wide:view!=='profile',notebook:view==='notebook'&&!loading&&!failure}" @cancel.prevent="emit('close')">
    <header class="modal-head"><h2>{{labels[view]}}</h2><button class="icon-button" :aria-label="view==='profile'?'Закрыть профиль':'Закрыть мастерскую'" @click="emit('close')">×</button></header>
    <template v-if="view==='profile'">
      <label class="field">Имя<input v-model="user.name" maxlength="80" placeholder="Как к вам обращаться"></label>
      <button class="profile-destination" @click="modal?.close();emit('handwriting')">
        <Icon name="pen"/>
        <span><strong>Мой почерк</strong><small>Стили, буквы и свои штрихи</small></span>
        <Icon name="next"/>
      </button>
      <button class="profile-destination" @click="modal?.close();emit('documents')">
        <Icon name="page"/>
        <span><strong>Мои документы</strong><small>Недавние работы и история печати</small></span>
        <Icon name="next"/>
      </button>
      <button class="link-btn" @click="emit('tour')">Повторить знакомство со студией</button>
    </template>
    <template v-else>
      <p v-if="loading" role="status">Открываем настройки…</p><p v-if="failure" role="alert">{{failure}}</p>
      <iframe :key="view" ref="frame" :title="labels[view]" @load="loaded"></iframe>
      <button class="link-btn" @click="emit('close')">Вернуться к почерку</button>
    </template>
  </dialog>
</template>

<style scoped>
.profile-modal.notebook {padding:0}
.profile-modal.notebook .modal-head,.profile-modal.notebook .link-btn {display:none}
.profile-modal.notebook iframe {display:block;width:100%;height:88dvh;margin:0;border:0}
.profile-destination {display:grid;grid-template-columns:auto 1fr auto;align-items:center;text-align:left;gap:12px;width:100%;margin-top:18px;padding:12px;border:1px solid var(--line);border-radius:12px}
.profile-destination:hover {border-color:var(--accent)}
.profile-destination+.profile-modal.notebook {padding:0}
.profile-modal.notebook .modal-head,.profile-modal.notebook .link-btn {display:none}
.profile-modal.notebook iframe {display:block;width:100%;height:88dvh;margin:0;border:0}
.profile-destination {margin-top:8px}
.profile-destination span {display:grid;gap:2px}
.profile-destination small {color:var(--muted)}
.profile-destination .icon {color:var(--accent)}
</style>
