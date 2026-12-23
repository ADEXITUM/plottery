<script setup lang="ts">
const pilot=import.meta.env.VITE_EDITION==='pro'
import {ref,onMounted} from 'vue'
import {useStudio} from '../data/store'
import Icon from '../components/Icon.vue'
import ModelManager from '../editor/ModelManager.vue'
const emit=defineEmits<{close:[];tour:[];handwriting:[];documents:[]}>()
const models=ref(false)
const user=useStudio().state.user
const modal=ref<HTMLDialogElement>()
onMounted(()=>modal.value?.showModal())
</script>
<template>
  <dialog ref="modal" class="profile-modal" aria-labelledby="profile-title" @cancel.prevent="emit('close')">
    <header class="modal-head"><h2 id="profile-title"><button v-if="models" class="icon-button" aria-label="Вернуться в профиль" @click="models=false">←</button>{{models?'Модели на устройстве':'Мой профиль'}}</h2><button class="icon-button" aria-label="Закрыть профиль" @click="emit('close')">×</button></header>
    <ModelManager v-if="models"/>
    <template v-else>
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
      <button class="profile-destination" @click="models=true">
        <Icon name="insert"/>
        <span><strong>Модели на устройстве</strong><small>Речь, текст и место в браузере</small></span>
        <Icon name="next"/>
      </button>
      <a :href="pilot?'/studio/?sample':'?sample'" target="_blank" rel="noopener">Проба почерка на плоттере ↗</a>
      <button class="link-btn" @click="emit('tour')">Повторить знакомство со студией</button>
    </template>
  </dialog>
</template>

<style scoped>
a{display:block;margin-top:18px;font-size:.9rem;color:var(--accent)}
.profile-destination {display:grid;grid-template-columns:auto 1fr auto;align-items:center;text-align:left;gap:12px;width:100%;margin-top:18px;padding:12px;border:1px solid var(--line);border-radius:12px}
.profile-destination:hover {border-color:var(--accent)}
.profile-destination+.profile-destination {margin-top:8px}
.profile-destination span {display:grid;gap:2px}
.profile-destination small {color:var(--muted)}
.profile-destination .icon {color:var(--accent)}
</style>
