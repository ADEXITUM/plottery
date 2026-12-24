<script setup lang="ts">
import {computed,ref} from 'vue'
import Icon from '../components/Icon.vue'
import {approximate} from './timing'

const props=defineProps<{index:number;count:number;busy:boolean;disabled:boolean;times:{seconds:number}[];total:number;hint:string}>()
const emit=defineEmits<{choose:[scope:'document'|'page'|'range',index?:number,last?:number];resume:[]}>()
const label=computed(()=>props.busy?'Ход печати':'Печать на плоттере')
const dialog=ref<HTMLDialogElement>()
const number=ref<number|string>(1)
const first=ref<number|string>(1),last=ref<number|string>(1)
const rangeValid=computed(()=>Number.isInteger(first.value)&&Number.isInteger(last.value)&&
  Number(first.value)>=1&&Number(first.value)<=Number(last.value)&&Number(last.value)<=props.count)
const valid=computed(()=>typeof number.value==='number'&&Number.isInteger(number.value)&&number.value>=1&&number.value<=props.count)
const timeLabel=(seconds:number)=>approximate(seconds).replace(/ 00 с$/,'')
const documentTime=computed(()=>props.total?timeLabel(props.total):'')
const rangeTime=computed(()=>{
  if(!rangeValid.value||!props.total)return ''
  const rows=props.times.slice(Number(first.value)-1,Number(last.value))
  return timeLabel(rows.reduce((sum,row)=>sum+row.seconds,0))
})
const pageTime=computed(()=>valid.value&&props.total?timeLabel(props.times[Number(number.value)-1].seconds):'')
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
  <button class="primary print-trigger" :disabled="disabled" @click="open"
    :aria-label="label" :aria-description="!busy&&documentTime?'Весь документ '+documentTime:undefined"
    :title="!busy&&!disabled?hint:undefined">
    <Icon name="plot"/><span>{{label}}<span v-if="!busy&&documentTime" class="print-time" :class="{minutes:documentTime.includes('мин')}"><span> · </span>{{documentTime}}</span></span>
  </button>
  <dialog ref="dialog" class="image-dialog print-choice" aria-labelledby="print-choice-title">
    <header class="welcome-head">
      <h2 id="print-choice-title">Что напечатать?</h2>
      <button class="dismiss" aria-label="Закрыть выбор страниц" @click="dialog?.close()">×</button>
    </header>
    <button class="choice" @click="choose('document')" aria-label="Весь документ с начала" :aria-description="documentTime||undefined">
      <Icon name="pages"/><span><strong>Весь документ с начала</strong><small>Страницы 1–{{count}} по порядку.<b v-if="documentTime">{{documentTime}}</b></small></span><Icon name="next"/>
    </button>
    <form @submit.prevent="choose('range')">
      <div class="page-field">
        <label>С <input aria-label="С какой страницы" type="number" v-model.number="first" min="1" :max="count" step="1" required inputmode="numeric" @focus="($event.target as HTMLInputElement).select()"></label>
        <label>по <input aria-label="По какую страницу" type="number" v-model.number="last" min="1" :max="count" step="1" required inputmode="numeric" @focus="($event.target as HTMLInputElement).select()"></label>
        <span>из {{count}}</span>
      </div>
      <p v-if="!rangeValid" class="warning" role="alert">Введите целые номера от 1 до {{count}}. Начало не может быть позже конца.</p>
      <button class="choice" type="submit" :disabled="!rangeValid" aria-label="Печатать диапазон" :aria-description="rangeTime||undefined">
        <Icon name="pages"/><span><strong>Печатать диапазон</strong><small v-if="rangeValid">Страниц к печати — {{Number(last)-Number(first)+1}}. Обе границы включены.<b v-if="rangeTime">{{rangeTime}}</b></small></span><Icon name="next"/>
      </button>
    </form>
    <form @submit.prevent="choose('page')">
      <label class="page-field">Отдельная страница
        <input type="number" v-model.number="number" min="1" :max="count" step="1" required inputmode="numeric" @focus="($event.target as HTMLInputElement).select()">
        <span>из {{count}}</span>
      </label>
      <p v-if="!valid" class="warning" role="alert">Укажите целое число от 1 до {{count}}.</p>
      <button class="choice" type="submit" :disabled="!valid" :aria-label="valid?'Только страницу '+number:'Выберите страницу'" :aria-description="pageTime||undefined">
        <Icon name="page"/><span><strong>{{valid?'Только страницу '+number:'Выберите страницу'}}</strong><small>После неё печать завершится.<b v-if="pageTime">{{pageTime}}</b></small></span><Icon name="next"/>
      </button>
    </form>
    <p class="meta">Сначала откроется мастер. Плоттер дождётся вашей команды.</p>
  </dialog>
</template>
<style scoped>
.print-trigger{width:20.5rem;white-space:nowrap;font-variant-numeric:tabular-nums}
.print-choice small b{display:block;white-space:nowrap;color:var(--accent);font-variant-numeric:tabular-nums}
.print-choice small:not(:has(b))::after{content:"";display:block;height:1.45em}
@media(max-width:470px){
  .print-trigger{font-size:.83rem;gap:5px}
  .print-time.minutes{display:block;font-size:.8rem}
  .print-time.minutes span{display:none}
}
@media(max-width:350px){
  .print-trigger .icon{width:16px;height:16px}
}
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
