<script setup lang="ts">
import {ref} from 'vue'
import Icon from '../components/Icon.vue'

const props=defineProps<{index:number;count:number;busy:boolean;disabled:boolean}>()
const emit=defineEmits<{choose:[scope:'document'|'page'];resume:[]}>()
const dialog=ref<HTMLDialogElement>()
function open(){
  if(props.busy)emit('resume')
  else if(props.count===1)emit('choose','document')
  else dialog.value?.showModal()
}
function choose(scope:'document'|'page'){
  dialog.value?.close()
  if(!props.busy&&!props.disabled)emit('choose',scope)
}
</script>
<template>
  <button class="primary print-trigger" :disabled="disabled" @click="open">
    <Icon name="plot"/>{{busy?'Ход печати':count>1?'Печать':'Печать на плоттере'}}
  </button>
  <dialog ref="dialog" class="image-dialog print-choice" aria-labelledby="print-choice-title">
    <header class="welcome-head">
      <h2 id="print-choice-title">Что напечатать?</h2>
      <button class="dismiss" aria-label="Закрыть выбор страниц" @click="dialog?.close()">×</button>
    </header>
    <button class="choice" @click="choose('document')" aria-label="Весь документ с начала">
      <Icon name="pages"/><span><strong>Весь документ с начала</strong><small>Страницы 1–{{count}}. Каждую запускаете отдельно.</small></span><Icon name="next"/>
    </button>
    <button class="choice" @click="choose('page')" :aria-label="'Только страницу '+(index+1)">
      <Icon name="page"/><span><strong>Только страницу {{index+1}}</strong><small>После неё печать завершится.</small></span><Icon name="next"/>
    </button>
    <p class="meta">Сначала откроется мастер. Плоттер дождётся вашей команды.</p>
  </dialog>
</template>
<style scoped>
.print-choice{width:min(450px,94vw)}
.choice{display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:center;text-align:left;width:100%;margin-top:12px;padding:16px;border-radius:12px;border:1px solid var(--line)}
.choice:hover,.choice:focus-visible{background:var(--tint);border-color:var(--accent)}
.choice .icon{color:var(--accent);width:22px;height:22px}
.choice small{display:block;color:var(--muted);margin-top:4px;line-height:1.45}
.print-choice .meta{margin:16px 0 0}
</style>
