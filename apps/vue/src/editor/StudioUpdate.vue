<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import {useStudio} from '../data/store'
import {plotter} from '../plotter/controller'
import {updateReady} from '../offline'

const props=defineProps<{blocked:boolean}>()
const store=useStudio()
const veil=ref<HTMLDialogElement>(),busy=ref(false),error=ref('')
const reason=computed(()=>{
  if(plotter.value?.busy)return 'После завершения печати'
  if(plotter.value?.port)return 'Сначала отключите плоттер'
  if(props.blocked||!store.ready)return 'После завершения операции'
  return ''
})
async function reload(){
  if(reason.value||busy.value||document.querySelector('dialog[open]'))return
  busy.value=true
  error.value=''
  veil.value?.showModal()
  try{
    await nextTick()
    await store.syncDocument()
    if(store.saveError||store.documentSaveError)throw Error()
    if(!reason.value)location.reload()
  }catch{
    error.value='Не удалось сохранить работу. Студия осталась открытой.'
  }finally{
    veil.value?.close()
    busy.value=false
  }
}
</script>
<template>
  <div v-if="updateReady" class="studio-update" role="status">
    <span>{{error||'Доступна новая версия'}}</span>
    <span v-if="reason">{{reason}}</span>
    <button v-else class="quiet" :disabled="busy" @click="reload">Обновить студию</button>
    <dialog ref="veil" @cancel.prevent>Сохраняем работу…</dialog>
  </div>
</template>
<style scoped>
.studio-update{display:flex;align-items:center;justify-content:center;gap:6px 16px;flex-wrap:wrap;background:var(--tint);font-size:.86rem;padding:7px 12px}
.studio-update button{font-size:.84rem;padding:5px 10px}
.studio-update dialog{margin:auto;background:var(--surface);color:var(--text);border:1px solid var(--line);border-radius:12px}
</style>
