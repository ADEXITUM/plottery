<script setup lang="ts">
import {computed,nextTick,onMounted,ref,watch} from 'vue'
import {desktop,plotter,acceptStatus,type PlotterPort} from './desktop'
import type {BedProfile} from '../data/model'
import type {DocumentPages} from '../rendering/document-layout'
import PrintStatus from './PrintStatus.vue'
const props=defineProps<{makeJob:()=>string;side?:'left'|'right';ready:boolean;problem:string;profile:BedProfile;page:number;pages:DocumentPages}>()
const api=desktop!,ports=ref<PlotterPort[]>([]),selected=ref(''),error=ref(''),pending=ref(false)
const savedPorts=ref<string[]>([]),settingsPort=ref('')
const speedKey='plottery.print-speed'
const printSpeed=ref<'standard'|'fast'>(localStorage.getItem(speedKey)==='standard'?'standard':'fast')
watch(printSpeed,value=>localStorage.setItem(speedKey,value))
const otherPorts=computed(()=>savedPorts.value.filter(p=>p!==selected.value))
const emit=defineEmits<{next:[];done:[];settings:[]}>()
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
watch([()=>props.page,()=>props.pages,()=>plotter.value?.phase],()=>{repeat.value=false})
const finished=computed(()=>plotter.value?.phase==='print'&&!plotter.value.busy&&sameJob.value&&!repeat.value)
const startLabel=computed(()=>props.side==='left'?'Показать первый штрих левой страницы':props.side==='right'?'Показать первый штрих правой страницы':'Показать первый штрих страницы')
const checked=computed(()=>plotter.value?.checked&&sameJob.value)
const busy=computed(()=>pending.value||plotter.value?.busy)
async function run(fn:()=>Promise<unknown>){
  if(busy.value)return
  pending.value=true;error.value=''
  try{await fn();acceptStatus(await api.Status())}catch(e){error.value=e instanceof Error?e.message:String(e)}
  finally{pending.value=false}
}
async function refresh(){
  const [available,saved]=await Promise.all([api.Ports(),api.SavedPlotterPorts()])
  ports.value=available??[];savedPorts.value=saved??[]
  if(!ports.value.some(p=>p.name===selected.value))selected.value=(ports.value.find(p=>p.ch340)??ports.value.find(p=>p.usb)??ports.value[0])?.name??''
}
onMounted(()=>{void refresh().catch(e=>{error.value=String(e)})})
function manual(action:'bind'|'close'|'forget'){
  return run(()=>api.Manual(JSON.stringify({action})))
}
</script>
<template>
  <section class="device-workflow" aria-label="Печать страницы">
    <PrintStatus :hide-finished="!finished"/>
    <template v-if="!plotter?.busy">
      <template v-if="!plotter?.port">
        <h3>Подключите плоттер</h3>
        <label class="field">Порт плоттера<select v-model="selected" @change="settingsPort=''" :disabled="busy||!ports.length"><option v-if="!ports.length" value="">Нет доступных портов</option><option v-for="p in ports" :key="p.name" :value="p.name">{{p.name}}{{p.ch340?' · USB CH340':p.usb?' · USB':''}}</option></select></label>
        <label v-if="selected&&otherPorts.length" class="field">Настройки плоттера<select v-model="settingsPort">
          <option value="">Для текущего порта {{selected}}</option><option v-for="p in otherPorts" :key="p" :value="p">Этот же плоттер раньше был на {{p}}</option></select></label>
        <button class="primary" :disabled="busy||!selected" @click="run(()=>api.Connect(selected,otherPorts.includes(settingsPort)?settingsPort:''))">Проверить и подключить</button>
        <div class="secondary"><button class="link-btn" :disabled="busy" @click="run(refresh)">Обновить порты</button>
        </div>
        <details class="sim-help"><summary>Проверить без плоттера</summary>
          <p>Симулятор заменяет USB-контроллер. Драйвер отправит ему ту же страницу и проверит координаты, первый штрих, очередь команд, остановку и возврат в парковку. Касание бумаги, чернила и механический зазор проверяют на плоттере.</p>
          <button class="quiet" :disabled="busy" @click="run(()=>api.Connect('SIM',''))">Подключить симулятор</button>
        </details>
      </template>
      <template v-else-if="!plotter.bound">
        <h3>Исходное положение ручки</h3>
        <p>Поставьте каретку у верхнего правого упора, как на схеме. Ручка должна быть поднята над бумагой.</p>
        <button class="primary" :disabled="busy" @click="manual('bind')">Запомнить положение</button>
        <p class="meta">При следующем подключении Plottery восстановит сохранённое положение.</p>
      </template>
      <template v-else-if="finished">
        <button v-if="page<pages.count" class="primary" @click="emit('next')">К следующей странице</button>
        <button v-else class="primary" @click="emit('done')">Готово</button>
        <button class="link-btn" @click="repeat=true">Напечатать ещё раз</button>
      </template>
      <template v-else-if="!ready">
        <h3>Проверьте размещение</h3><p>{{problem}}</p>
        <button class="quiet" @click="emit('settings')">Открыть настройки стола</button>
      </template>
      <template v-else>
        <h3>{{side==='left'?'Левая страница':side==='right'?'Правая страница':'Страница'}} готова к печати</h3>
        <p>{{checked?'Ручка поднята над первым штрихом.':'Уложите бумагу по схеме. Плоттер сам пройдёт через парковку и подведёт ручку к первому штриху.'}}</p>
        <label class="field">Скорость печати<select v-model="printSpeed" :disabled="busy"><option value="fast">Быстрая · 5000 мм/мин</option><option value="standard">Обычная · 1800 мм/мин</option></select></label>
        <button class="primary" :disabled="busy" @click="run(()=>api.PrintPageAtSpeed(makeJob(),printSpeed))">Напечатать страницу {{page}}</button>
        <button v-if="!checked" class="link-btn" :disabled="busy" @click="run(()=>api.CheckStart(makeJob()))">{{startLabel}}</button>
      </template>
    </template>
    <template v-if="plotter?.bound&&!plotter.busy">
      <button class="quiet" :disabled="busy" @click="run(()=>api.Park(profile.edge,profile.depth))">Вернуть ручку в парковку вверху справа</button>
      <p v-if="plotter.phase==='park'" role="status">{{plotter.message}}</p>
    </template>
    <p v-if="error" class="warning" role="alert">{{error}}</p>
    <details v-if="plotter?.simulated&&plotter.simulatorLog" class="device-settings">
      <summary>Журнал симулятора</summary><pre>{{plotter.simulatorLog}}</pre>
    </details>
    <details v-if="plotter?.port&&!plotter.simulated&&plotter.bound&&!busy" class="device-settings">
      <summary>Настройки подключения</summary>
      <p>Если плоттер перемещали вне Plottery, сбросьте сохранённую позицию перед новой печатью.</p>
      <button class="quiet" @click="manual('forget')">Сбросить отсчёт стола</button>
    </details>
    <div v-if="plotter?.port" class="connection">
      <span>{{plotter.simulated?'Симулятор · без USB':'Плоттер · '+plotter.port}}</span>
      <button v-if="!plotter.busy" class="link-btn" :disabled="busy" @click="manual('close')">Отключить</button>
    </div>
  </section>
</template>
<style scoped>
.device-workflow{display:grid;gap:1rem;align-content:start}.device-workflow h3,.device-workflow p,.device-workflow .field{margin:0}
.device-workflow h3{font-size:1.25rem;line-height:1.25}.device-workflow p{line-height:1.45;color:var(--muted)}
.device-workflow>.primary,.device-workflow>.quiet{justify-self:stretch;min-height:2.6rem}
.device-workflow>.link-btn{justify-self:start}.secondary{display:flex;align-items:center;flex-wrap:wrap;gap:.65rem 1rem}
.device-settings{border-top:1px solid var(--line);padding-top:.8rem;margin-top:.4rem;font-size:.86rem}
.device-settings summary{cursor:pointer;color:var(--muted)}.device-settings[open]>*+*{margin-top:.85rem}
.connection{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.6rem;color:var(--muted);font-size:.85rem}
.sim-help summary,.device-settings summary{cursor:pointer;color:var(--accent)}.sim-help p{margin:.55rem 0 .8rem}
.device-settings pre{font: .79rem/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:13rem;overflow:auto;background:var(--board);padding:.65rem;border-radius:.45rem}
</style>
