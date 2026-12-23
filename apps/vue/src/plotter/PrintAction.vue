<script setup lang="ts">
import {computed,ref} from 'vue'
import Icon from '../components/Icon.vue'

const props=defineProps<{index:number;count:number;busy:boolean;disabled:boolean}>()
const emit=defineEmits<{choose:[scope:'document'|'page'|'range',index?:number,last?:number];resume:[]}>()
const dialog=ref<HTMLDialogElement>()
const number=ref<number|string>(1)
const first=ref<number|string>(1),last=ref<number|string>(1)
const rangeValid=computed(()=>Number.isInteger(first.value)&&Number.isInteger(last.value)&&
  Number(first.value)>=1&&Number(first.value)<=Number(last.value)&&Number(last.value)<=props.count)
const valid=computed(()=>typeof number.value==='number'&&Number.isInteger(number.value)&&number.value>=1&&number.value<=props.count)
function open(){
  number.value=first.value=props.index+1
  last.value=props.count
  if(props.busy)emit('resume')
  else if(props.count===1)emit('choose','document')
  else dialog.value?.showModal()
}
function choose(scope:'document'|'page'|'range'){
  if(scope==='range'&&!rangeValid.value)return
  if(props.busy||props.disabled||(scope==='page'&&!valid.value))return
  dialog.value?.close()
  if(scope==='range'){emit('choose',scope,Number(first.value)-1,Number(last.value));return}
  emit('choose',scope,scope==='page'?Number(number.value)-1:0)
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
      <Icon name="pages"/><span><strong>Весь документ с начала</strong><small>Страницы 1–{{count}} по порядку.</small></span><Icon name="next"/>
    </button>
    <form @submit.prevent="choose('range')">
      <div class="page-field">
        <label>С <input aria-label="С какой страницы" type="number" v-model.number="first" min="1" :max="count" step="1" required inputmode="numeric" @focus="($event.target as HTMLInputElement).select()"></label>
        <label>по <input aria-label="По какую страницу" type="number" v-model.number="last" min="1" :max="count" step="1" required inputmode="numeric" @focus="($event.target as HTMLInputElement).select()"></label>
        <span>из {{count}}</span>
      </div>
      <p v-if="!rangeValid" class="warning" role="alert">Введите целые номера от 1 до {{count}}. Начало не может быть позже конца.</p>
      <button class="choice" type="submit" :disabled="!rangeValid" aria-label="Печатать диапазон">
        <Icon name="pages"/><span><strong>Печатать диапазон</strong><small v-if="rangeValid">Страниц к печати — {{Number(last)-Number(first)+1}}. Обе границы включены.</small></span><Icon name="next"/>
      </button>
    </form>
    <form @submit.prevent="choose('page')">
      <label class="page-field">Отдельная страница
        <input type="number" v-model.number="number" min="1" :max="count" step="1" required inputmode="numeric" @focus="($event.target as HTMLInputElement).select()">
        <span>из {{count}}</span>
      </label>
      <p v-if="!valid" class="warning" role="alert">Укажите целое число от 1 до {{count}}.</p>
      <button class="choice" type="submit" :disabled="!valid" :aria-label="valid?'Только страницу '+number:'Выберите страницу'">
        <Icon name="page"/><span><strong>{{valid?'Только страницу '+number:'Выберите страницу'}}</strong><small>После неё печать завершится.</small></span><Icon name="next"/>
      </button>
    </form>
    <p class="meta">Сначала откроется мастер. Плоттер дождётся вашей команды.</p>
  </dialog>
</template>
<style scoped>
.print-choice{width:min(450px,94vw);max-height:90dvh;overflow:auto}
.print-choice form{border-top:1px solid var(--line);padding-top:16px;margin-top:16px}
.page-field{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-weight:600}
.page-field input{width:5em;font-size:1rem;text-align:center}
.page-field span{font-weight:400;color:var(--muted)}
.choice{display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:center;text-align:left;width:100%;margin-top:12px;padding:16px;border-radius:12px;border:1px solid var(--line)}
.choice:hover,.choice:focus-visible{background:var(--tint);border-color:var(--accent)}
.choice .icon{color:var(--accent);width:22px;height:22px}
.choice small{display:block;color:var(--muted);margin-top:4px;line-height:1.45}
.print-choice .meta{margin:16px 0 0}
</style>
