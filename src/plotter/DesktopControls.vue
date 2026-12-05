<script setup lang="ts">
import {computed,nextTick,onBeforeUnmount,onMounted,ref,watch} from 'vue'
import {desktop,plotter,acceptStatus,dismissedPlotterRun,type PlotterPort} from './desktop'
import type {BedProfile} from '../data/model'
import type {DocumentPages} from '../rendering/document-layout'
import PrintStatus from './PrintStatus.vue'
import Icon from '../components/Icon.vue'
const props=defineProps<{makeJob:()=>string;side?:'left'|'right';face:string;ready:boolean;problem:string;profile:BedProfile;page:number;pages:DocumentPages}>()
const api=desktop!,ports=ref<PlotterPort[]>([]),selected=ref(''),error=ref(''),pending=ref(false)
const savedPorts=ref<string[]>([]),settingsPort=ref('')
const speedKey='plottery.print-speed'
const printSpeed=ref<'standard'|'fast'>(localStorage.getItem(speedKey)==='standard'?'standard':'fast')
watch(printSpeed,value=>localStorage.setItem(speedKey,value))
const otherPorts=computed(()=>savedPorts.value.filter(p=>p!==selected.value))
const emit=defineEmits<{next:[];done:[];settings:[];started:[]}>()
const sameJob=ref(false),repeat=ref(false)
watch([()=>props.pages,()=>props.page,()=>props.ready,()=>plotter.value?.jobDigest,()=>plotter.value?.busy],async(_,__,onCleanup)=>{
  let active=true
  onCleanup(()=>{active=false})
  sameJob.value=false
  const expected=plotter.value?.jobDigest
  if(!expected||plotter.value?.busy||!props.ready)return
  await nextTick()
  try {
    const bytes=new TextEncoder().encode(props.makeJob())
    const digest=await crypto.subtle.digest('SHA-256',bytes)
    if(active)sameJob.value=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')===expected
  }catch{ /* The next start check will report any invalid geometry. */ }
},{immediate:true,flush:'post'})
watch([()=>props.page,()=>props.pages,()=>plotter.value?.run],()=>{repeat.value=false})
const finished=computed(()=>plotter.value?.phase==='print'&&!plotter.value.busy&&sameJob.value&&!repeat.value)
const startLabel=computed(()=>props.side==='left'?'Показать первый штрих левой страницы':props.side==='right'?'Показать первый штрих правой страницы':'Показать первый штрих страницы')
const checked=computed(()=>plotter.value?.checked&&sameJob.value)
const busy=computed(()=>pending.value||plotter.value?.busy)
const contactOpen=ref(false),contact=ref<number|undefined>(),contactNote=ref('')
const paperLabel=computed(()=>props.face==='upright-left'?'Левая страница тетради А4':props.face==='upright-right'?'Правая страница тетради А4':
  props.face==='lower'?'Левая страница обычной тетради':props.face==='upper'?'Правая страница обычной тетради':'Отдельный лист')
watch([contactOpen,()=>plotter.value?.port,()=>props.face],async([open,port,face],_,onCleanup)=>{
  let current=true
  onCleanup(()=>{current=false})
  contact.value=undefined;contactNote.value=''
  if(!open||!port||port==='SIM')return
  try{const value=await api.PaperContact(port,face);if(current)contact.value=value||undefined}
  catch(e){if(current)contactNote.value=String(e)}
})
async function saveContact(){
  const port=plotter.value?.port,face=props.face,value=contact.value
  if(!port||!value)return
  await run(async()=>{
    await api.SavePaperContact(port,face,value)
    if(plotter.value?.port===port&&props.face===face)contactNote.value='Ход сохранён для этой бумаги.'
  })
}
async function run(fn:()=>Promise<unknown>){
  if(busy.value)return
  pending.value=true;error.value=''
  try{await fn();acceptStatus(await api.Status())}catch(e){error.value=e instanceof Error?e.message:String(e)}
  finally{pending.value=false}
}
async function refresh(){
  const [available,saved]=await Promise.all([api.Ports(),api.SavedPlotterPorts()])
  ports.value=available??[];savedPorts.value=saved??[]
  if(selected.value!=='SIM'&&!ports.value.some(p=>p.name===selected.value))selected.value=(ports.value.find(p=>p.ch340)??ports.value.find(p=>p.usb)??ports.value[0])?.name??''
}
onMounted(()=>{void refresh().catch(e=>{error.value=String(e)})})
function manual(action:'bind'|'close'|'forget'){
  return run(()=>api.Manual(JSON.stringify({action})))
}
// The continuation and print buttons can occupy the same pixels on successive pages.
const changingPage=ref(false)
let unlockPrint:ReturnType<typeof setTimeout>
function guardNextClick(){
  changingPage.value=true
  clearTimeout(unlockPrint)
  unlockPrint=setTimeout(()=>{changingPage.value=false},800)
}
onBeforeUnmount(()=>clearTimeout(unlockPrint))
function nextPage(){
  guardNextClick()
  dismissedPlotterRun.value=plotter.value?.run
  emit('next')
}
function printPage(event:MouseEvent){
  if(changingPage.value||event.detail>1)return
  return run(async()=>{
    await api.PrintPageAtSpeed(props.makeJob(),printSpeed.value)
    emit('started')
  })
}
function preventHeldActivation(event:KeyboardEvent){
  if(event.repeat&&(event.key==='Enter'||event.key===' '))event.preventDefault()
}
</script>
<template>
  <section class="device-workflow" aria-label="Печать страницы">
    <PrintStatus :hide-finished="!finished"/>
    <div v-if="!plotter?.busy" class="workflow-main">
      <template v-if="!plotter?.port">
        <h3>Подключите плоттер</h3>
        <div class="input-row">
          <label class="field" for="print-port">Устройство</label>
          <select id="print-port" v-model="selected" @change="settingsPort=''" :disabled="busy">
            <option v-if="!ports.length" value="" disabled>USB-порт не найден</option>
            <option v-for="p in ports" :key="p.name" :value="p.name">{{p.name}}{{p.ch340?' · USB CH340':p.usb?' · USB':''}}</option>
            <option value="SIM">Симулятор · без USB</option>
          </select>
          <button class="refresh-port" :disabled="busy" aria-label="Обновить порты" title="Обновить порты" @click="run(refresh)"><Icon name="refresh"/></button>
        </div>
        <p v-if="selected==='SIM'" class="hint">Прогон страницы без USB проверяет очередь штрихов и возврат ручки в парковку.</p>
        <details v-if="selected&&selected!=='SIM'&&otherPorts.length" class="transfer-port">
          <summary>Плоттер раньше был на другом порту</summary>
          <label class="field">Настройки плоттера<select v-model="settingsPort" :disabled="busy">
            <option value="">Для текущего порта {{selected}}</option>
            <option v-for="p in otherPorts" :key="p" :value="p">Использовать настройки {{p}}</option>
          </select></label>
        </details>
        <button class="primary" :disabled="busy||!selected" @click="run(()=>api.Connect(selected,selected!=='SIM'&&otherPorts.includes(settingsPort)?settingsPort:''))">{{selected==='SIM'?'Подключить симулятор':'Проверить и подключить'}}</button>
      </template>
      <template v-else-if="!plotter.bound">
        <h3>Исходное положение ручки</h3>
        <p>Поставьте ручку в обычном поднятом положении у верхнего правого упора и подтвердите. После этого плоттер сам перемещает каретку.</p>
        <button class="primary" :disabled="busy" @click="manual('bind')">Запомнить положение</button>
      </template>
      <template v-else-if="finished">
        <p v-if="page<pages.count&&!plotter.turnPage">{{face==='upright-left'?'Положите правую страницу А4 на сетку, а левую на опору.':side==='left'?'Оставьте разворот на месте для правой страницы.':'Положите следующий лист на стол.'}}</p>
        <button v-if="page<pages.count" class="primary" @click="nextPage">{{plotter.turnPage?'Лист перевёрнут · к странице '+(page+1):'К странице '+(page+1)}}</button>
        <button v-else class="primary" @click="emit('done')">Готово</button>
        <button class="text-action" @click="guardNextClick();repeat=true">Напечатать ещё раз</button>
      </template>
      <template v-else-if="!ready">
        <h3>Проверьте размещение</h3><p>{{problem}}</p>
        <button class="primary" @click="emit('settings')">Открыть настройки стола</button>
      </template>
      <template v-else>
        <h3>Готово к печати</h3>
        <div class="field"><label for="print-speed">Скорость печати</label><select id="print-speed" v-model="printSpeed" :disabled="busy">
          <option value="fast">Быстрая · 5000 мм/мин</option><option value="standard">Обычная · 1800 мм/мин</option>
        </select></div>
        <div class="print-actions">
          <button class="primary" :disabled="busy||changingPage" @keydown="preventHeldActivation" @click="printPage"><Icon name="plot"/>Напечатать страницу {{page}}</button>
          <p v-if="checked" role="status">Ручка поднята над первым штрихом.</p>
          <button v-else class="text-action" :disabled="busy" @click="run(()=>api.CheckStart(makeJob()))">{{startLabel}}</button>
        </div>
      </template>
    </div>
    <p v-if="error" class="warning" role="alert">{{error}}</p>
    <p v-if="plotter?.phase==='park'&&!plotter.busy" role="status">{{plotter.message}}</p>
    <button v-if="plotter?.port&&plotter.bound&&!plotter.simulated&&!busy" class="text-action" @click="manual('forget')">Каретку сдвинули вручную</button>
    <details v-if="plotter?.port" class="device-options">
      <summary><span class="connection-dot" aria-hidden="true"/>{{plotter.simulated?'Симулятор · без USB':'Плоттер · '+plotter.port}}</summary>
      <div class="device-menu">
        <button v-if="plotter.bound" class="menu-action" :disabled="busy" @click="run(()=>api.Park(profile.edge,profile.depth))">Вернуть ручку в парковку</button>
        <details v-if="!plotter.simulated" @toggle="contactOpen=($event.target as HTMLDetailsElement).open">
          <summary>Касание бумаги</summary>
          <p>{{paperLabel}}. Измерьте просвет от кончика до бумаги в обычном поднятом положении. Сохранение оставляет ручку на месте.</p>
          <label class="field">Ход до касания, мм<input v-model.number="contact" type="number" min=".1" max="10" step=".1" :disabled="busy" @input="contactNote=''"></label>
          <button class="quiet" :disabled="busy||!contact||contact<.1||contact>10" @click="saveContact">Сохранить ход</button>
          <p v-if="contactNote" role="status">{{contactNote}}</p>
        </details>
        <button class="menu-action" :disabled="busy" @click="manual('close')">Отключить</button>
      </div>
    </details>
    <details v-if="plotter?.operationLog" class="device-log">
      <summary>{{plotter.simulated?'Журнал симулятора':'Журнал плоттера'}}</summary><pre>{{plotter.operationLog}}</pre>
    </details>
  </section>
</template>
<style scoped>
.device-workflow,.workflow-main,.print-actions,.device-menu{display:grid;min-width:0;align-content:start}
.device-workflow{gap:1.15rem}
.workflow-main{gap:1.3rem}
.device-workflow h3,.device-workflow p,.device-workflow .field{margin:0}
.device-workflow h3{font-size:1.35rem;line-height:1.2;letter-spacing:-.025em}
.device-workflow p{font-size:.9rem;line-height:1.5;color:var(--muted)}
.input-row{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto;gap:.45rem}
.input-row label{grid-column:1/-1}
.device-workflow select{width:100%;min-height:2.65rem;padding-left:.8rem}
.refresh-port{display:grid;place-items:center;width:2.65rem;height:2.65rem;border:1px solid var(--line);border-radius:9px;color:var(--accent)}
.workflow-main .primary{min-height:2.8rem;width:100%;border-radius:.7rem}
.print-actions{gap:.55rem}
.print-actions p,.text-action{text-align:center}
.text-action{width:fit-content;justify-self:center;color:var(--accent);font-weight:550;font-size:.88rem;padding:.5rem .3rem}
.text-action:hover,.menu-action:hover{text-decoration:underline}
.device-options{border-top:1px solid var(--line);padding-top:.9rem}
.device-options>summary,.transfer-port summary,.device-menu summary{cursor:pointer;color:var(--muted);font-size:.86rem}
.connection-dot{display:inline-block;background:var(--accent);width:.45rem;height:.45rem;border-radius:50%;margin:0 .45rem .1rem .15rem}
.device-menu{gap:.85rem;padding:.9rem 0 0 1rem}
.menu-action{color:var(--accent);justify-self:start;text-align:left;font-size:.88rem;padding:.15rem 0}
.device-menu details[open]>p,.device-menu details[open]>button,.transfer-port[open]>label{margin-top:.65rem}
.device-log summary{color:var(--muted);font-size:.86rem;cursor:pointer}
.device-log pre{font:.78rem/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:12rem;overflow:auto;background:var(--board);padding:.7rem;border-radius:.5rem}
</style>
