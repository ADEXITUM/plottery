<script setup lang="ts">
import {computed,ref,watch,inject} from 'vue'
import Icon from '../components/Icon.vue'
import {printSeries} from './print-series'
import {duration} from './timing'
import {useController} from './controller'
const {commands,plotter,bridgeError,silencePage,dismissedPlotterRun}=useController()
const props=defineProps<{compact?:boolean;hideFinished?:boolean;replay?:boolean}>()
const emit=defineEmits<{resume:[]}>()
const s=plotter,observedRun=ref<number>()
watch(()=>s.value,state=>{if(state?.busy)observedRun.value=state.run},{immediate:true})
const series=inject(printSeries,undefined)
const totalTime=computed(()=>{
  const t=series?.value
  return t&&t.count>1&&t.run===s.value?.run?duration(t.seconds):''
})
const canPause=computed(()=>{
  const p=s.value
  return p?.busy&&p.phase==='print'&&(p.paused||(!p.returning&&p.strokes!==1)||(p.spread?.leftPage&&!p.spread.leftParked))
})
const failed=computed(()=>!!bridgeError.value||s.value?.phase==='error')
const finished=computed(()=>s.value?.phase==='print'&&!s.value.busy)
const stopped=computed(()=>['stopped','previewStopped','parkStopped','liftStopped','circleStopped','contactStopped'].includes(s.value?.phase??''))
const visible=computed(()=>!!bridgeError.value||(s.value&&dismissedPlotterRun.value!==s.value.run&&(
  failed.value||s.value.busy||(finished.value&&!props.hideFinished&&(s.value.jobDigest||!props.compact||observedRun.value===s.value.run))||(stopped.value&&observedRun.value===s.value.run))))
function dismiss(){silencePage();dismissedPlotterRun.value=s.value?.run;bridgeError.value=''}
const phases:Record<string,string>={connect:'Проверяем подключение',circle:'Проверяем круг в воздухе',manual:'Плоттер выполняет команду',setup:'Сохраняем настройку',lift:'Проверяем подъём ручки',align:'Подводим к метке на сетке',mount:'Подводим пустой держатель',detach:'Поднимаем ручку на месте',hover:'Подводим ручку над меткой',contact:'Проверяем касание бумаги',park:'Ручка едет в парковку',preview:'Ручка едет к первому штриху',stopping:'Останавливаем плоттер'}
const title=computed(()=>{
  if(s.value?.phase==='print'&&s.value.paused)return 'На паузе · ручка поднята'
  if(s.value?.phase==='print'&&s.value.pausePending)return 'Завершаем штрих и поднимаем ручку…'
  if(failed.value)return 'Проверьте плоттер'
  if(finished.value&&!props.replay&&s.value?.turnPage)return 'Переверните лист'
  if(finished.value)return 'Страница '+s.value?.page+' готова'
  if(s.value?.phase==='stopped')return 'Печать остановлена'
  if(s.value?.phase==='parkStopped')return 'Возврат ручки остановлен'
  if(s.value?.phase==='previewStopped')return 'Проверка начала остановлена'
  if(s.value?.phase==='circleStopped')return 'Проба круга остановлена'
  if(s.value?.phase==='liftStopped')return 'Проба подъёма остановлена'
  if(s.value?.phase==='contactStopped')return 'Проба касания остановлена'
  if(s.value?.phase==='print')return s.value.returning?'Возврат ручки':'Печать страницы '+s.value.page+' из '+s.value.pages
  return phases[s.value?.phase??'']??''
})
const pauseError=ref('')
async function pause(){
  if(!s.value)return
  pauseError.value=''
  try{await commands?.SetPaused(s.value.run,!s.value.paused)}catch(e){pauseError.value=String(e)}
}
// Count acknowledged moves even inside a continuous contour. Only parking confirms completion.
const progress=computed(()=>{
  const p=s.value
  return p?.totalMoves?{value:p.acceptedMoves,max:p.totalMoves}:{value:p?.sent??0,max:p?.strokes??0}
})
const percent=computed(()=>Math.min(99,Math.floor(100*progress.value.value/(progress.value.max||1))))
const eta=computed(()=>{
  const p=s.value
  const {value,max}=progress.value
  if(!p||!p.busy||!p.elapsedSeconds||p.returning||p.paused||p.pausePending||p.elapsedSeconds<5||value<3||value>=max)return ''
  return duration(Math.ceil(p.elapsedSeconds*(max-value)/value))
})
async function stop(){try{await commands?.Stop()}catch(e){bridgeError.value=String(e)}}
</script>
<template>
  <section v-if="visible" class="print-status" :class="{compact:props.compact,problem:failed}" aria-label="Состояние плоттера">
    <p v-if="s?.spread?.leftPage&&!compact" class="meta">Разворот {{s.spread.leftPage}}–{{s.spread.leftPage+1}} · {{s.spread.leftParked?'левая готова':'сначала левая страница'}}</p>
    <template v-if="compact && s && s.phase==='print'&&!failed">
      <div class="mini">
        <button class="mini-title" aria-label="Вернуться к печати" title="Вернуться к печати" @click="emit('resume')">
          <Icon name="plot"/>
          <span>
            <strong role="status">{{finished||s.returning||s.paused||s.pausePending?title:'Стр. '+s.page+' из '+s.pages+' · '+percent+'%'}}</strong>
            <small v-if="finished">{{totalTime?'Серия за '+totalTime:'Готово за '+duration(s.elapsedSeconds)}} · Открыть</small>
            <small v-else-if="s.paused">Не сдвигайте лист и ручку</small>
            <small v-else-if="s.strokes===1&&!s.returning&&!canPause&&!eta">Один штрих · без паузы</small>
            <small v-else>{{eta?'Ещё ≈ '+eta:duration(s.elapsedSeconds)+' с начала'}}</small>
          </span>
        </button>
        <button v-if="canPause" class="mini-action" :disabled="s.pausePending" :aria-label="s.paused?'Продолжить':'Пауза'" :title="s.paused?'Продолжить':'Пауза'" @click="pause">
          <Icon :name="s.paused?'play':'pause'"/>
        </button>
        <button v-if="s.busy" class="mini-action danger-btn" aria-label="Остановить" title="Остановить печать" @click="stop"><Icon name="stop"/></button>
        <template v-else>
          <button v-if="s.reminder" class="mini-action" aria-label="Выключить сигнал" title="Выключить сигнал" @click="silencePage"><Icon name="bell"/></button>
          <button class="mini-action" aria-label="Скрыть сообщение плоттера" @click="dismiss">×</button>
        </template>
      </div>
      <progress v-if="s.busy&&s.strokes" :value="progress.value" :max="progress.max" aria-label="Передача задания"/>
      <p v-if="pauseError&&s.busy" role="alert">{{pauseError}}</p>
      <slot v-if="finished"/>
    </template>
    <template v-else>
    <div class="status-heading"><strong role="status">{{title}}</strong>
      <button v-if="canPause&&s" class="quiet" :disabled="s.pausePending" @click="pause">{{s.paused?'Продолжить':'Пауза'}}</button>
      <button v-if="s?.busy&&['align','park','preview','print','lift','circle','mount','detach','hover','contact','stopping'].includes(s.phase)" class="danger-btn stop-print" :disabled="s.phase==='stopping'" @click="stop">Остановить</button>
      <button v-else-if="compact&&!s?.busy" class="dismiss" aria-label="Скрыть сообщение плоттера" @click="dismiss">×</button>
    </div>
    <progress v-if="s?.busy&&s.phase==='print'&&s.strokes" :value="progress.value" :max="progress.max" aria-label="Передача задания"/>
    <template v-if="s?.busy&&s.phase==='print'">
      <p v-if="s.paused&&s.returning&&s.spread?.leftParked">Левая готова. После продолжения начнётся правая страница.</p>
      <p v-else-if="s.paused">Продолжение со следующего штриха. Сохраните положение бумаги и ручки. Для замены ручки остановите печать и заново проверьте касание.</p>
      <p v-else-if="!s.returning&&s.strokes">Передано {{percent}}% · {{eta?'Осталось примерно '+eta:'Уточняем время страницы…'}}</p>
      <p v-if="s.strokes===1&&!s.returning&&!canPause" class="meta">Один непрерывный штрих. Пауза возможна только между штрихами.</p>
      <p v-if="pauseError" role="alert">{{pauseError}}</p>
    </template>
    <p v-if="finished&&s" class="elapsed"><Icon name="clock"/> Страница напечатана за {{duration(s.elapsedSeconds)}}</p>
    <p v-if="finished&&totalTime">Время печати серии · {{totalTime}} без смены листов</p>
    <button v-if="finished&&s?.reminder" class="quiet" @click="silencePage">Выключить сигнал</button>
    <p v-if="failed||stopped" :class="{'output-error':failed}" :role="failed?'alert':undefined">{{bridgeError||s?.message}}</p>
    <p v-if="s?.phase==='stopped'">Проверьте бумагу. Новый запуск начнётся с первого штриха страницы.</p>
    <template v-else-if="finished&&!replay&&s?.turnPage">
      <p>Ручка в парковке. Перелистните один лист.<template v-if="s.face==='upright-right'"> Левая страница — на сетку, правая — на опору.</template><template v-else> Выровняйте новый разворот.</template><template v-if="compact"> Дальше страница {{s.page+1}}.</template></p>
    </template>
    <p v-else-if="finished&&!compact">Ручка поднята и вернулась в парковку X200 Y30.</p>
    <details v-if="!compact&&s?.page&&(finished||s.phase==='print')"><summary>Подробности задания</summary>
      <p>{{s.port==='SIM'?'Симулятор':'Порт '+s.port}} · Страница {{s.page}} из {{s.pages}}{{['upper','upright-right'].includes(s.face)?' · правая':['lower','upright-left'].includes(s.face)?' · левая':''}}</p>
      <p>Передано штрихов {{s.sent}} из {{s.strokes}}<template v-if="finished"> · X{{s.x}} Y{{s.y}} мм</template></p>
    </details>
    <slot v-if="finished"/>
    </template>
  </section>
</template>
<style scoped>
.print-status{display:grid;gap:.5rem;padding:1rem;border-left:3px solid var(--accent);background:var(--board);border-radius:.5rem;color:var(--text)}
.print-status.compact{max-width:36rem;margin:0 0 1rem;padding:.55rem .85rem}
.print-status.problem{border-color:#cb7a4e}
.status-heading{display:flex;align-items:center;flex-wrap:wrap;gap:.45rem}.status-heading strong{margin-right:auto}
.print-status progress{width:100%;height:.45rem;accent-color:var(--accent)}
.print-status p{margin:0;font-size:.88rem;line-height:1.4}.print-status details{font-size:.82rem;color:var(--muted)}
.print-status summary{cursor:pointer;width:fit-content}.print-status details p{margin-top:.4rem}
.mini,.mini-title,.elapsed{display:flex;align-items:center;gap:8px}
.mini-title{flex:1;min-width:0;text-align:left}
.mini-title .icon,.elapsed .icon{color:var(--accent);flex:none}
.mini-title:hover strong{color:var(--accent)}
.mini-title span{display:grid;gap:2px;font-size:.85rem;line-height:1.25}
.mini-title small{font-size:.77rem;color:var(--muted);font-variant-numeric:tabular-nums}
.mini-action{display:grid;place-items:center;flex:none;width:32px;height:32px;padding:0;border-radius:9px}
.mini-action:not(.danger-btn){background:var(--tint);color:var(--accent)}
.mini-action:hover{outline:1px solid currentColor}
.mini-action .icon{width:17px;height:17px}
.print-status progress{accent-color:var(--accent);appearance:none;border:0;border-radius:5px;overflow:hidden;background:var(--line)}
.print-status progress::-webkit-progress-bar{background:var(--line)}
.print-status progress::-webkit-progress-value{background:var(--accent);border-radius:5px}
.compact progress{height:6px}
.elapsed{font-weight:600;font-variant-numeric:tabular-nums}
</style>
