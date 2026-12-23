<script setup lang="ts">
import {ref,watch} from 'vue'
import Icon from '../components/Icon.vue'
import type {useSimulation} from './simulation'

const {sim,valid,editing}=defineProps<{sim:ReturnType<typeof useSimulation>;valid:boolean;editing:boolean}>()
const help=ref<HTMLDialogElement>(),actions=ref<HTMLElement>()
function heldKey(e:KeyboardEvent){
  if(e.repeat&&(e.key==='Enter'||e.key===' '))e.preventDefault()
}
watch(()=>[sim.phase,sim.held,sim.canPause],()=>{
  if(document.activeElement===document.body&&!help.value?.open)
    actions.value?.querySelector<HTMLButtonElement>('button:enabled:not(.danger-btn)')?.focus({preventScroll:true})
},{flush:'post'})
</script>

<template>
  <section class="simulation" aria-label="Симулятор" :data-phase="sim.phase" @keydown="heldKey">
    <div class="status">
      <div class="title" role="status">{{editing?'Примите букву или отмените правку':sim.title}}</div>
      <p v-if="sim.error" role="alert">{{sim.error}}</p>
      <div v-else-if="sim.phase==='printing'" class="progress">
        <progress aria-label="Печать" :value="sim.percent" max="100"/>{{sim.percent}}%
      </div>
      <p v-else-if="!valid">Сначала исправьте образец</p>
      <p v-else-if="sim.phase==='done'">Повтор воспроизведёт те же штрихи</p>
      <p v-else>Один лист в симуляторе · без USB</p>
    </div>
    <div ref="actions" class="actions">
      <template v-if="sim.phase==='printing'">
        <button class="quiet" :disabled="!sim.canPause" @click="sim.pause"><Icon :name="sim.status?.paused?'play':'pause'"/>{{sim.status?.paused?'Продолжить':'Пауза'}}</button>
        <button class="danger-btn" :disabled="!sim.canStop" @click="sim.stop"><Icon name="stop"/>Остановить</button>
      </template>
      <button v-else-if="sim.phase==='ready'||sim.phase==='done'" class="primary" :disabled="sim.held||editing" @click="sim.start">
        <Icon :name="sim.phase==='done'?'refresh':'play'"/>{{sim.phase==='done'?'Повторить в SIM':'Запустить в SIM'}}
      </button>
      <button v-else class="primary" :disabled="!valid||editing||sim.phase==='preparing'" @click="sim.prepare">
        <Icon name="plot"/>{{sim.phase==='preparing'?'Проверяем…':'Подготовить в SIM'}}
      </button>
    </div>
    <button v-if="sim.phase!=='printing'" class="icon-button" aria-label="Помощь и журнал SIM" title="Помощь и журнал SIM" @click="help?.showModal()"><Icon name="help"/></button>
    <dialog ref="help" aria-labelledby="sim-title">
      <header><h2 id="sim-title">Симулятор печати</h2><button class="quiet" autofocus @click="help?.close()">Закрыть</button></header>
      <p>SIM проверяет положение листа и подводит виртуальное перо к началу. Печать начнётся только после «Запустить в SIM». Для реального устройства ещё нужно проверить модель, укладку и зажим.</p>
      <p>Пауза наступает после подъёма пера. Для повтора дождитесь возврата ручки. После остановки или сбоя подготовьте лист заново. Если модуль не загружается, проверьте соединение и обновите страницу.</p>
      <h3>Журнал SIM</h3>
      <p v-if="sim.error">{{sim.error}}</p>
      <template v-if="sim.status">
        <p>Запуск {{sim.status.run}} · {{sim.status.phase}} · {{sim.status.sent}} из {{sim.status.strokes}} штрихов</p>
        <code v-if="sim.status.jobDigest">SHA-256 {{sim.status.jobDigest}}</code>
        <pre>{{sim.status.operationLog||sim.status.message}}</pre>
      </template>
      <p v-else>Для текущей версии образца ещё нет проверки.</p>
    </dialog>
  </section>
</template>

<style scoped>
.simulation{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-items:center;gap:14px;padding:18px 24px;background:white;border-top:1px solid var(--line)}
.title{font-size:1rem;font-weight:650;line-height:1.25}
.status p,.progress{font-size:.87rem;margin-top:4px;color:var(--muted)}
.status p[role=alert]{color:var(--danger);overflow-wrap:anywhere}
.actions,.progress,header{display:flex;align-items:center;gap:8px}
.actions button{min-height:44px}
.actions .primary{min-width:192px}
.icon-button{color:var(--muted)}
[data-phase=done] .title{color:#00674e}
progress{width:100%;accent-color:var(--accent)}
dialog{width:min(94vw,550px);padding:22px;color:var(--text);background:white;border:none;border-radius:16px}
dialog::backdrop{background:#13213f88}
header{justify-content:space-between}
dialog p,pre,code{margin-top:12px;font-size:.92rem}
h3{margin:18px 0 0;font-size:1rem}
code,pre{display:block;overflow-wrap:anywhere;white-space:pre-wrap;font-size:.8rem}
@media(max-width:1100px){
  .simulation{grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:12px 18px}
  .actions{grid-row:2;grid-column:1/-1}
  .actions button{flex:1}
}
@media(max-width:820px){
  .simulation{padding:9px 16px max(10px,env(safe-area-inset-bottom));box-shadow:0 -4px 18px #152d5308}
  .title{font-size:.94rem}
  .status p,.progress{font-size:.8rem;margin-top:1px}
  .status p[role=alert]{max-height:16dvh;overflow:auto}
}
</style>
