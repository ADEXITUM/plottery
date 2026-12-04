<script setup lang="ts">
import {onBeforeUnmount,ref} from 'vue'
import type {BedProfile} from '../data/model'
import type {Rect} from './bed'

const props=defineProps<{profile:BedProfile;paper:Rect}>()
const token=crypto.randomUUID()
const port=ref('COM3'),x=ref<number>(),y=ref<number>(),depth=ref<number>()
const feed=ref(3000)
const active=ref(false),busy=ref(false),down=ref(false),status=ref(''),at=ref<{x:number;y:number}>()
let leaving=false
const headers={'Content-Type':'application/json','X-Plottery-Session':token}
function release() {
  if(active.value) void fetch('/api/carriage',{method:'POST',headers,body:JSON.stringify({action:'close'}),keepalive:true}).catch(()=>{})
}
window.addEventListener('pagehide',release)
onBeforeUnmount(()=>{window.removeEventListener('pagehide',release);leaving=true;if(!busy.value)release()})
async function run(action:string,corner?:string) {
  if(busy.value)return
  if(!corner&&['bind','correct','move'].includes(action)&&(!Number.isFinite(x.value)||!Number.isFinite(y.value))) {
    status.value='Укажите обе координаты по шкале стола.';return
  }
  if(action==='down'&&(!Number.isFinite(depth.value)||Math.abs(depth.value!)<.1||Math.abs(depth.value!)>10)){
    status.value='Укажите проверяемый ход Z со знаком, от 0,1 до 10 мм по модулю.';return
  }
  busy.value=true;status.value=''
  try {
    const {paper,profile}=props
    const res=await fetch('/api/carriage',{method:'POST',headers,body:JSON.stringify({action,port:port.value,
      corner,x:corner?undefined:x.value,y:corner?undefined:y.value,depth:depth.value,feed:feed.value,clip:{edge:profile.edge,depth:profile.depth},
      paper:[[paper.x,paper.y],[paper.x+paper.w,paper.y+paper.h]]})})
    if(!res.headers.get('content-type')?.includes('application/json')) throw Error('Для управления запустите локальную студию через studio.cmd.')
    const data=await res.json()
    if(data.closed)active.value=false
    if(!data.ok)throw Error(data.error)
    active.value=action!=='close';down.value=data.down;at.value={x:data.x,y:data.y}
    status.value=active.value?'':'Соединение закрыто.'
  } catch(e){status.value=e instanceof Error?e.message:'Соединение недоступно.'}
  finally {busy.value=false;if(leaving)release()}
}
</script>
<template>
  <section class="bed-controls" aria-label="Управление кареткой">
    <h3>Каретка плоттера</h3>
    <label v-if="!active" class="field">USB-порт<input v-model.trim="port" :disabled="busy"></label>
    <template v-if="!active">
      <p>Поднятая ручка должна стоять у верхнего правого упора.</p>
      <button class="primary" :disabled="busy" @click="run('bind','TR')">Ручка у верхнего правого упора</button>
    </template>
    <p v-if="active&&at" role="status">По привязке X{{at.x}} Y{{at.y}} мм · ручка {{down?'опущена':'поднята'}}</p>
    <details v-if="active">
    <summary>Координаты переезда</summary>
    <div class="dimension-pair">
      <label class="field">X стола, мм<input v-model.number="x" type="number" step=".1"></label>
      <label class="field">Y стола, мм<input v-model.number="y" type="number" step=".1"></label>
    </div>
    </details>
    <template v-if="active">
      <label class="field">Переезд, мм/мин<select v-model.number="feed"><option :value="1200">1200</option><option :value="3000">3000</option><option :value="5000">5000</option></select></label>
      <div class="dimension-pair"><button class="quiet" :disabled="busy" @click="run('move')">Перейти в X,Y</button>
        <button class="quiet" :disabled="busy" @click="run('parkRight')">В парковку справа</button></div>
      <button class="quiet" :disabled="busy||down" @click="run('correct')">Уточнить текущие X,Y без движения</button>
      <label class="field">Ход от высоты переезда, мм со знаком<input v-model.number="depth" type="number" step=".1"></label>
      <div class="dimension-pair"><button class="quiet" :disabled="busy||down" @click="run('down')">Опустить на месте</button>
        <button class="quiet" :disabled="busy" @click="run('up')">Поднять</button></div>
      <button class="quiet" :disabled="busy" @click="run('close')">Отключить каретку</button>
    </template>
    <p v-if="busy||status" role="status">{{busy?'Выполняется команда…':status}}</p>
  </section>
</template>
