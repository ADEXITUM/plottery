<script setup lang="ts">
import {computed,inject,nextTick,onUnmounted,ref,watch} from 'vue'
import {markTravelDown,travel,upperRightPark,upperRightStop} from './bed'
import {penOrigin} from './instructions'
import PenReference from './PenReference.vue'
import {usbSupported} from './web'
import {useController} from './controller'
import type {BedProfile,PenPoint} from '../data/model'
import type {DocumentPages} from '../rendering/document-layout'
import {printSpeed as studioSpeed} from './print-speed'
import {approximate,defaultPrintSpeed,estimateSeconds} from './timing'
import PrintStatus from './PrintStatus.vue'
import {track} from '../pilot/track'
import HelpRequest from '../pilot/HelpRequest.vue'
import Icon from '../components/Icon.vue'
const {commands,plotter,silencePage,acceptStatus,dismissedPlotterRun}=useController()
const props=defineProps<{sample?:boolean;discover?:boolean;replaySpeed?:'standard'|'fast';archivePage?:(job:string,speed:'standard'|'fast',right?:string)=>Promise<void>;advanced:boolean;singlePage?:boolean;lastPage?:number;makeJob:()=>string;rightJob?:{error?:string;raw?:string;strokes?:PenPoint[][]};strokes?:PenPoint[][];contactProbe?:string;side?:'left'|'right';face:string;ready:boolean;problem:string;profile:BedProfile;page:number;pages:Pick<DocumentPages,'count'>;
  sameJob:boolean;paperReady:boolean;printHeld:boolean;step:'device'|'paper'|'print';placementHeading:string;placementSteps:string[];turnedSpread:boolean}>()
const api=commands,error=ref(''),pending=ref(false)
const width=ref(travel.width),height=ref(travel.height)
const parkReachable=computed(()=>width.value>upperRightStop.x-upperRightPark.x+.08&&height.value>markTravelDown+.08)
const requireCheck=!!props.sample||!!props.replaySpeed
const internalSim=import.meta.env.VITE_INTERNAL_SIM==='1'&&!requireCheck
const simulate=ref(internalSim)
const printSpeed=props.sample?ref(defaultPrintSpeed):props.replaySpeed?ref(props.replaySpeed):studioSpeed
const pilot=import.meta.env.VITE_EDITION==='demo'||import.meta.env.VITE_EDITION==='pro'
const refused=ref(false),clearance=ref(false)
const modelConfirmed=ref(false),tableConfirmed=ref(false)
const canConnect=computed(()=>!busy.value&&parkReachable.value&&(!props.sample||props.discover||(modelConfirmed.value&&tableConfirmed.value)))
const emit=defineEmits<{handwriting:[];pending:[active:boolean];problem:[detail:string];checking:[];next:[];done:[];history:[];settings:[];requested:[job:string,speed:'standard'|'fast',right?:string];started:[];rejected:[];confirmPaper:[];guide:[];holdPrint:[];step:[step:typeof props.step];contactPanel:[open:boolean];useStop:[on:boolean]}>()
const repeat=ref(false)
watch([()=>props.page,()=>props.pages,()=>plotter.value?.run],()=>{repeat.value=false})
const finished=computed(()=>plotter.value?.phase==='print'&&!plotter.value.busy&&props.sameJob&&!repeat.value)
const hasNext=computed(()=>!props.singlePage&&props.page<(props.lastPage??props.pages.count))
const nextLabel=computed(()=>{
  const next=' · к странице '+(props.page+1)
  if(plotter.value?.turnPage)return 'Лист перевёрнут'+next
  if(props.face==='upright-left')return 'Правая страница на сетке'+next
  if(props.side==='left'&&props.face==='lower')return 'К правой странице '+(props.page+1)
  return 'Бумага уложена'+next
})
const checked=computed(()=>plotter.value?.checked&&props.sameJob)
const busy=computed(()=>pending.value||plotter.value?.busy)
watch(pending,active=>emit('pending',active),{flush:'sync'})
watch(error,message=>emit('problem',message))
watch(()=>plotter.value?.port,(port,last)=>{
  if(last&&!port){
    clearance.value=modelConfirmed.value=tableConfirmed.value=false
    liftDistance.value=1
  }
})
function connect(){
  if(canConnect.value)return run(()=>api.connectUSB(width.value,height.value))
}
function checkStart(event:MouseEvent){
  if(event.detail>1||props.printHeld||!props.paperReady||!props.ready)return
  return run(()=>{
    const job=props.makeJob()
    emit('checking')
    return api.CheckStart(job)
  })
}
const byStop=ref(false),emptyPath=ref(false)
watch([byStop,()=>plotter.value?.port],()=>{emptyPath.value=false})
watch(()=>plotter.value?.phase,phase=>{if(phase==='align')byStop.value=false})
function approachMark(event:MouseEvent){
  if(!byStop.value||!emptyPath.value||event.detail>1||props.printHeld)return
  emptyPath.value=false
  return run(()=>api.ApproachMark(props.profile.edge,props.profile.depth))
}
watch(byStop,value=>emit('useStop',value))
watch(()=>plotter.value?.port,()=>{byStop.value=false})
const fromPark=computed(()=>plotter.value?.bound&&plotter.value.x===upperRightPark.x&&plotter.value.y===upperRightPark.y&&!plotter.value.candidate)
const liftDistance=ref<number>(1)
const liftReady=computed(()=>!!plotter.value?.liftReady)
const trial=computed(()=>plotter.value?.liftTrial??0)
const editedTrialRun=ref<number>()
const editingLift=computed(()=>editedTrialRun.value!==undefined&&editedTrialRun.value===plotter.value?.run)
watch(()=>plotter.value?.port,()=>{editedTrialRun.value=undefined})
const validLift=computed(()=>liftDistance.value>=.1&&liftDistance.value<=(plotter.value?.candidate?1:5))
const workflow=ref<HTMLElement>()
watch([()=>plotter.value?.port,()=>plotter.value?.bound,liftReady,()=>props.paperReady],async()=>{
  if(!workflow.value?.contains(document.activeElement))return
  await nextTick()
  workflow.value?.querySelector<HTMLElement>('h3')?.focus({preventScroll:true})
})
const contactOpen=ref(false),contact=ref<number|undefined>(),savedContact=ref<number>(),contactNote=ref('')
const estimate=computed(()=>props.strokes&&approximate(estimateSeconds(props.strokes,printSpeed.value,1,savedContact.value||5)))
const canSetContact=computed(()=>!!plotter.value?.port&&!plotter.value.simulated&&plotter.value.bound&&liftReady.value)
const rightContact=ref<number>()
const spreadEstimate=computed(()=>props.strokes&&props.rightJob?.strokes&&approximate(
  estimateSeconds(props.strokes,printSpeed.value,1,savedContact.value||2)+
  estimateSeconds(props.rightJob.strokes,printSpeed.value,1,rightContact.value||2)))
watch([()=>!!props.rightJob,()=>plotter.value?.port,canSetContact,()=>plotter.value?.busy,savedContact],async([pair,port,available,moving],_,onCleanup)=>{
  rightContact.value=undefined
  if(!pair||!port||!available||moving)return
  let current=true
  onCleanup(()=>{current=false})
  try{
    const value=await api.PaperContact(port,'upper')
    if(current)rightContact.value=value
  }catch(e){if(current)error.value=String(e)}
},{immediate:true})
const waitingContact=computed(()=>canSetContact.value&&savedContact.value===undefined)
const needsContact=computed(()=>canSetContact.value&&savedContact.value===0)
const parkAfterStop=computed(()=>!plotter.value?.simulated&&plotter.value?.bound&&plotter.value.phase.toLowerCase().endsWith('stopped'))
const showContact=computed(()=>canSetContact.value&&!finished.value&&(!props.sample||props.paperReady)&&(contactOpen.value||
  (props.step==='print'&&props.ready&&props.paperReady&&needsContact.value)))
const minGap=computed(()=>Math.round(Math.abs(plotter.value?.liftMm??0)*10+1)/10)
const emptyHolder=ref(false),fitRun=ref<number>(),fitted=ref(false)
const fitting=computed(()=>fitRun.value!==undefined&&plotter.value?.run===fitRun.value&&!plotter.value.busy?plotter.value.phase:'')
const validContact=computed(()=>typeof contact.value==='number'&&contact.value>0&&contact.value<=10&&
  (fitted.value?contact.value===Math.abs(plotter.value?.liftMm??0):contact.value>=minGap.value))
const probePlaced=computed(()=>props.paperReady&&props.step==='print'&&!!props.contactProbe)
const hoverRun=ref<number>()
const atMark=computed(()=>hoverRun.value!==undefined&&plotter.value?.run===hoverRun.value&&
  plotter.value.phase==='hover'&&!plotter.value.busy&&probePlaced.value)
const probeRun=ref<number>()
const probeResult=computed(()=>probeRun.value!==undefined&&plotter.value?.run===probeRun.value&&
  plotter.value.phase==='contact'&&!plotter.value.busy)
watch(()=>showContact.value&&probePlaced.value,open=>emit('contactPanel',open),{immediate:true})
watch([()=>props.contactProbe,probePlaced,()=>plotter.value?.port,canSetContact],()=>{
  probeRun.value=hoverRun.value=fitRun.value=undefined
  emptyHolder.value=fitted.value=false
})
onUnmounted(()=>emit('contactPanel',false))
const paperLabel=computed(()=>props.face==='upright-left'?'Левая страница тетради А4':props.face==='upright-right'?'Правая страница тетради А4':
  props.face==='lower'?'Левая страница обычной тетради':props.face==='upper'?'Правая страница обычной тетради':'Отдельный лист')
watch([()=>plotter.value?.port,()=>props.face,canSetContact,()=>plotter.value?.busy],async([port,face,available,moving],previous,onCleanup)=>{
  let current=true
  onCleanup(()=>{current=false})
  if(port!==previous[0]||face!==previous[1]||available!==previous[2]){
    contact.value=savedContact.value=undefined
    contactOpen.value=false
    contactNote.value=''
    probeRun.value=undefined
  }
  if(!available||!port||moving||savedContact.value!==undefined)return
  try{
    const value=await api.PaperContact(port,face)
    if(current){savedContact.value=value;contact.value=value||undefined}
  }catch(e){
    if(current){savedContact.value=0;contactNote.value=String(e)}
  }
},{immediate:true})
function fitPen(step:'mount'|'detach'|'fitted',event:MouseEvent){
  const probe=props.contactProbe
  if(!probePlaced.value||!probe||props.printHeld||event.detail>1||!canSetContact.value)return
  if(step==='mount'?!emptyHolder.value:fitting.value!==(step==='detach'?'mount':'detach'))return
  emptyHolder.value=false
  return run(async()=>{
    await api.FitPen(probe,step)
    const state=await api.Status()
    if(props.contactProbe!==probe)return
    savedContact.value=0
    contact.value=hoverRun.value=probeRun.value=undefined
    fitted.value=step==='fitted'
    if(fitted.value){
      contact.value=Math.abs(state.liftMm)
      probeRun.value=state.run
    }
    fitRun.value=state.run
    acceptStatus(state)
  })
}
watch(fitting,phase=>{if(phase==='mount'||phase==='detach')emit('holdPrint')})
async function saveContact(){
  const port=plotter.value?.port,face=props.face,value=contact.value
  if(!port||!value||!probeResult.value||!probePlaced.value||!validContact.value)return
  await run(async()=>{
    await api.SavePaperContact(port,face,value)
    if(plotter.value?.port===port&&props.face===face){
      savedContact.value=value
      contactOpen.value=false
      contactNote.value=''
    }
  })
}
function newPen(){
  return run(async()=>{
    await api.Manual(JSON.stringify({action:'pen'}))
    savedContact.value=0
    emptyHolder.value=fitted.value=false
    contact.value=probeRun.value=hoverRun.value=fitRun.value=undefined
  })
}
function prepareContact(event:MouseEvent){
  const probe=props.contactProbe
  if(!probePlaced.value||!probe||props.printHeld||event.detail>1)return
  return run(async()=>{
    emptyHolder.value=fitted.value=false
    fitRun.value=undefined
    await api.PreparePaperContact(probe)
    const state=await api.Status()
    if(props.contactProbe!==probe)return
    savedContact.value=0
    contact.value=probeRun.value=undefined
    hoverRun.value=state.run
    acceptStatus(state)
  })
}
function probeContact(event:MouseEvent){
  const probe=props.contactProbe,value=contact.value
  if(!atMark.value||!probe||value===undefined||!validContact.value||props.printHeld||event.detail>1)return
  return run(async()=>{
    await api.ProbePaperContact(probe,value)
    const state=await api.Status()
    if(props.contactProbe!==probe)return
    probeRun.value=state.run
    acceptStatus(state)
  })
}
function probeLift(reverse=false){
  if(!validLift.value)return
  const direction=(trial.value>0?1:-1)*(reverse?-1:1)
  return run(()=>api.ProbePenLift(direction*liftDistance.value))
}
async function run(fn:()=>Promise<unknown>){
  if(busy.value)return
  pending.value=true;error.value=''
  try{await fn();acceptStatus(await api.Status())}catch(e){error.value=e instanceof Error?e.message:String(e)}
  finally{pending.value=false}
}
function manual(action:'bindPark'|'bind'|'close'|'forget'|'circle'|'confirmCircle'){
  return run(()=>api.Manual(JSON.stringify({action})))
}
function nextPage(){
  silencePage()
  dismissedPlotterRun.value=plotter.value?.run
  emit('next')
}
if(import.meta.env.VITE_EDITION==='pro')watch(()=>error.value||plotter.value?.phase==='error',failed=>{if(failed)track('studioUsbError')})
const checkPro=inject<(()=>Promise<boolean>)|undefined>('checkPro',undefined)
let disposed=false
onUnmounted(()=>{disposed=true})
function printPage(event:MouseEvent,pair=false){
  const right=pair?props.rightJob?.raw:undefined
  const current=plotter.value
  const ready=()=>!disposed&&!!current&&current.run===plotter.value?.run&&!plotter.value?.busy&&
    (!pair||(right&&right===props.rightJob?.raw&&(current.simulated||rightContact.value)))&&
    current.port===plotter.value?.port&&plotter.value?.bound&&props.step==='print'&&
    (!requireCheck||checked.value)&&!props.printHeld&&props.paperReady&&props.ready&&
    liftReady.value&&!waitingContact.value&&!needsContact.value&&!showContact.value
  if(event.detail>1||!ready())return
  return run(async()=>{
    const job=props.makeJob(),speed=printSpeed.value
    const unchanged=()=>ready()&&speed===printSpeed.value&&props.makeJob()===job
    if(import.meta.env.VITE_EDITION==='pro'&&!checkPro)throw Error('Не удалось проверить доступ.')
    if(checkPro&&(!await checkPro()||!unchanged()))return
    if(import.meta.env.VITE_EDITION==='pro'){
      if(!props.archivePage)throw Error('Архив недоступен. Задание не отправлено.')
      await props.archivePage(job,speed,right)
      if(!unchanged())return
    }
    emit('requested',job,speed,right)
    try {
      if(right)await api.PrintSpread(job,right,speed)
      else await api.PrintPageAtSpeed(job,speed)
    }
    catch(error) {emit('rejected');throw error}
    emit('started')
  })
}
function preventHeldActivation(event:KeyboardEvent){
  if(event.repeat&&(event.key==='Enter'||event.key===' '))event.preventDefault()
}
</script>
<template>
  <section class="device-workflow" aria-label="Печать страницы">
    <PrintStatus :hide-finished="!finished||step!=='print'" :replay="!!replaySpeed"/>
    <div v-if="!requireCheck&&plotter?.busy&&plotter.phase==='print'">
      <button class="quiet" @click="emit('handwriting')">Сменить почерк</button>
      <p class="meta">Откроется редактор. Уже отправленная страница или пара допишется прежним почерком.</p>
    </div>
    <div v-if="!plotter?.busy" ref="workflow" class="workflow-main">
      <template v-if="refused">
        <h3>Пока не удалось подтвердить совместимость</h3>
        <p>Остановимся здесь. Опишите, что сделала ручка, и укажите модель, чтобы мы могли проверить её поддержку.</p>
        <HelpRequest v-if="pilot"/>
        <button class="quiet" :disabled="busy" @click="refused=false">Выбрать порт заново</button>
      </template>
      <template v-else-if="step==='device'&&!plotter?.port">
        <h3 tabindex="-1">{{internalSim?'Как печатать?':'Подключите плоттер'}}</h3>
        <div v-if="internalSim" class="section-switch" role="group" aria-label="Способ печати">
          <button :aria-pressed="!simulate" :disabled="busy" @click="simulate=false">Плоттер USB</button>
          <button :aria-pressed="simulate" :disabled="busy" @click="simulate=true">Симулятор</button>
        </div>
        <template v-if="simulate">
          <p class="hint">Проверьте укладку, печать и возврат ручки без подключения плоттера. Результат появится в истории с пометкой «Симуляция».</p>
          <button class="primary" :disabled="busy" @click="run(()=>api.connectSimulator())">Подключить симулятор</button>
        </template>
        <template v-else>
          <p v-if="!usbSupported()" role="alert">Нет доступа к Web Serial. Откройте студию в Chrome или Edge на компьютере через HTTPS или localhost.</p>
          <template v-else>
            <p v-if="discover">Подключите питание и USB-кабель. В окне браузера выберите порт плоттера. Сначала прочитаем настройки без движения ручки.</p>
            <template v-else-if="sample">
              <p>Выберите USB-порт плоттера. Проверим ответ контроллера без движения ручки.</p>
              <label class="confirm"><input type="checkbox" v-model="modelConfirmed" :disabled="busy">Мой плоттер с продольной кареткой. Ход от правого верхнего упора — {{travel.width}} мм влево и {{travel.height}} мм вниз.</label>
              <label class="confirm"><input type="checkbox" v-model="tableConfirmed" :disabled="busy">Зажим снят. Путь каретки свободен.</label>
            </template>
            <p v-else>Выберите порт плоттера в Chrome или Edge на компьютере. Проверим контроллер без движения. Привязка и настройки ручки действуют до отключения.</p>
            <details v-if="!sample" class="travel-options">
              <summary>Настроить ход каретки</summary>
              <label class="field">Ход влево от упора, мм<input type="number" min="1" step=".1" v-model.number="width" :disabled="busy"></label>
              <label class="field">Ход вниз от упора, мм<input type="number" min="1" step=".1" v-model.number="height" :disabled="busy"></label>
            </details>
            <p v-if="!parkReachable" role="alert">При таком ходе верхний правый угол недоступен. Проверьте размеры от правого верхнего упора.</p>
            <button class="primary" :disabled="!canConnect" @click="connect">Выбрать USB-порт</button>
          </template>
        </template>
      </template>
      <template v-else-if="step==='device'&&!plotter?.bound&&plotter?.candidate">
        <h3 tabindex="-1">Этой версии пока нет в списке</h3>
        <p>Проверьте, что выбрали порт пишущего плоттера. Настройки осей совпали. Можно проверить подъём ручки и круг в воздухе.</p>
        <p>{{penOrigin}} Уберите бумагу и зажимы.</p>
        <label class="confirm"><input type="checkbox" v-model="clearance">Это мой пишущий плоттер. Ручка свободно движется на 1 мм вверх и вниз, каретка — на 13 мм влево и вниз.</label>
        <button class="primary" :disabled="busy||!clearance" @click="manual('bind')">Запомнить положение</button>
        <button class="text-action" :disabled="busy" @click="manual('close')">Выбрать другой порт</button>
      </template>
      <template v-else-if="step==='device'&&!plotter?.bound">
        <p v-if="sample" class="hint">Плоттер распознан. Профиль подходит для пробной печати.</p>
        <template v-if="!byStop">
          <h3 tabindex="-1">Одна метка для старта и возврата</h3>
          <PenReference :advanced="advanced"/>
          <p v-if="plotter?.phase==='align'">Сверьте кончик сбоку. Если он точно над пересечением, запомните положение. При расхождении совместите его с меткой без усилия.</p>
          <p v-else>Освободите стол. Совместите поднятый кончик с меткой без усилия. Если он уже там, оставьте каретку на месте. Кнопка ничего не двигает.</p>
          <button class="primary" :disabled="busy" @click="manual('bindPark')">Запомнить положение</button>
          <button v-if="plotter?.phase!=='align'" class="text-action" :disabled="busy" @click="byStop=true">Не вижу метку · выставить по упору</button>
        </template>
        <template v-else>
          <h3 tabindex="-1">Восстановите положение по упору</h3>
          <p>Освободите стол. Поднимите ручку высоко над сеткой. Без усилия доведите свободную каретку вправо и вверх до конца хода. При сопротивлении остановитесь.</p>
          <label class="confirm"><input type="checkbox" v-model="emptyPath" :disabled="busy">Каретка у правого верхнего упора. Кончик поднят, путь влево и вниз свободен.</label>
          <button class="primary" :disabled="busy||printHeld||!emptyPath" @keydown="preventHeldActivation" @click="approachMark">Подвести к метке на столе</button>
          <button class="text-action" @click="byStop=false">Показать метку</button>
        </template>
      </template>
      <template v-else-if="step==='device'&&plotter?.circleReady&&!liftReady">
        <h3 tabindex="-1">2 из 2 · Круг в воздухе</h3>
        <template v-if="plotter.circleDone">
          <p>Ручка описала круг, не коснувшись стола?</p>
          <button class="primary" :disabled="busy" @click="manual('confirmCircle')">Да, круг получился</button>
          <button class="text-action" :disabled="busy" @click="refused=true;manual('close')">Нет, произошло другое</button>
        </template>
        <template v-else>
          <p>Ручка поднимется и опишет круг диаметром 8 мм. Убедитесь, что первые 13 мм влево и вниз свободны.</p>
          <button class="primary" :disabled="busy" @keydown="preventHeldActivation" @click="$event.detail<2&&manual('circle')">Проверить круг</button>
        </template>
      </template>
      <template v-else-if="step==='device'&&!liftReady">
        <h3 tabindex="-1">{{plotter?.candidate?'1 из 2 · Подъём ручки':'Проверьте подъём ручки'}}</h3>
        <template v-if="trial&&!editingLift">
          <p>Ход {{Math.abs(trial)}} мм. {{fromPark?'Держатель сначала опустился, затем поднялся обратно?':'Держатель сначала поднялся, затем опустился обратно?'}}</p>
          <button class="primary" :disabled="busy" @click="run(()=>api.SavePenLift(trial))">Да, сохранить подъём</button>
          <button class="text-action" :disabled="busy" @click="liftDistance=Math.abs(trial);editedTrialRun=plotter?.run">Изменить ход или повторить</button>
          <button v-if="plotter?.candidate" class="text-action" :disabled="busy" @click="refused=true;manual('close')">Нет, произошло другое</button>
        </template>
        <template v-else>
          <p>Уберите бумагу. Снимите ручку, не сдвигая каретку, или закрепите её высоко. Проверьте свободный ход держателя вверх и вниз. {{fromPark?'Он должен опуститься и вернуться вверх.':'Он должен подняться и вернуться вниз.'}}</p>
          <details :open="advanced||editingLift"><summary>Ход проверки · {{liftDistance}} мм</summary>
          <label class="field">Ход пробы, мм<input v-model.number="liftDistance" type="number" min=".1" :max="plotter?.candidate?1:5" step=".1" :disabled="busy"></label>
          </details>
          <button class="primary" :disabled="busy||!validLift" @keydown="preventHeldActivation" @click="$event.detail<2&&probeLift()">{{trial?'Повторить пробу':'Проверить подъём'}}</button>
          <button v-if="trial&&!plotter?.candidate" class="text-action" :disabled="busy||!validLift" @keydown="preventHeldActivation" @click="$event.detail<2&&probeLift(true)">Проверить обратное направление</button>
        </template>
      </template>
      <template v-else-if="step==='device'">
        <h3 tabindex="-1">{{plotter?.simulated?'Симулятор подключён':'Плоттер подключён'}}</h3>
        <button class="primary" :disabled="busy" @click="emit('step','paper')">К укладке бумаги</button>
      </template>
      <template v-else-if="parkAfterStop">
        <h3 tabindex="-1">Освободите путь в парковку</h3>
        <p>Не сдвигайте бумагу. Убедитесь, что ручка может подняться и вернуться вправо вверх. Если каретку сдвигали, отключите плоттер и подключитесь заново.</p>
        <button class="primary" :disabled="busy||!liftReady||printHeld" @click="run(()=>api.Park(profile.edge,profile.depth))">Вернуть ручку в парковку</button>
      </template>
      <template v-else-if="step==='paper'">
        <h3 tabindex="-1">{{placementHeading}}</h3>
        <p v-if="placementSteps.length===1">{{placementSteps[0]}}</p>
        <ol v-else class="placement-steps"><li v-for="instruction in placementSteps" :key="instruction">{{instruction}}</li></ol>
        <div class="print-actions">
          <button v-if="!replaySpeed" class="text-action" :disabled="busy" @click="emit('guide')">Показать укладку по шагам</button>
          <button class="primary" :disabled="busy" @click="emit('confirmPaper')">{{paperReady?'К печати':turnedSpread?'Тетрадь уложена':'Бумага уложена · к печати'}}</button>
          <template v-if="!ready"><p role="alert">{{problem}}</p><slot/></template>
          <button v-if="!ready&&!sample" class="text-action" @click="emit('settings')">Настройки стола</button>
        </div>
      </template>
      <template v-else-if="!plotter?.port||!plotter.bound">
        <h3 tabindex="-1">Подключите плоттер</h3>
        <button class="primary" :disabled="busy" @click="emit('step','device')">К подключению</button>
      </template>
      <template v-else-if="!liftReady">
        <h3 tabindex="-1">Проверьте подъём ручки</h3>
        <button class="primary" :disabled="busy" @click="emit('step','device')">К настройке пера</button>
      </template>
      <template v-else-if="finished">
        <slot name="edited"/>
        <p v-if="hasNext&&!plotter.turnPage">{{face==='upright-left'?'Правая страница — на сетку, левая — на опору.':face==='lower'?'Оставьте разворот на месте.':side?'Уложите следующую страницу по схеме.':'Положите следующий лист на стол.'}}</p>
        <button v-if="hasNext" class="primary" @click="nextPage">{{nextLabel}}</button>
        <button v-else class="primary" @click="silencePage();dismissedPlotterRun=plotter.run;emit('done')">Готово</button>
        <button class="text-action" @click="silencePage();emit('holdPrint');repeat=true">Напечатать ещё раз</button>
        <button v-if="!requireCheck" class="text-action" @click="emit('history')">История печати</button>
      </template>
      <template v-else-if="!ready">
        <h3 tabindex="-1">Проверьте размещение</h3><p role="alert">{{problem}}</p>
        <slot/>
        <button v-if="!sample" class="primary" @click="emit('settings')">Открыть настройки стола</button>
      </template>
      <template v-else-if="!paperReady">
        <h3 tabindex="-1">Подтвердите укладку бумаги</h3>
        <button class="primary" :disabled="busy" @click="emit('step','paper')">К укладке бумаги</button>
      </template>
      <p v-else-if="waitingContact" role="status">Проверяем сохранённое касание…</p>
      <h3 v-else-if="needsContact" tabindex="-1">Касание бумаги</h3>
      <template v-else>
        <h3 tabindex="-1">{{showContact?'Замена ручки и проба':requireCheck&&!checked?'Проверьте начало строки':'Готово к печати'}}</h3>
        <slot v-if="sample&&!showContact" name="start" :checked="checked"/>
        <button v-if="canSetContact&&!sample" class="quiet" @click="newPen">Другая тетрадь или ручка · сбросить касания</button>
        <button v-if="canSetContact&&!sample" type="button" class="quiet" @click="contactOpen=!contactOpen">{{contactOpen?'Закрыть настройку':'Проверить касание этой стороны'}}</button>
        <p v-if="canSetContact&&!showContact&&savedContact" class="meta"><template v-if="advanced">{{paperLabel}} · зазор {{savedContact}} мм. </template>Если изменилась толщина бумаги под ручкой, проверьте касание заново.</p>
        <slot v-if="!showContact" name="route" :busy="busy"/>
        <p v-if="estimate&&!showContact" class="meta">Печать страницы {{estimate}} · {{printSpeed==='fast'?'5000':'1800'}} мм/мин</p>
        <div v-if="!showContact" class="print-actions">
          <button v-if="!requireCheck||checked" class="primary" :disabled="busy||printHeld" @keydown="preventHeldActivation" @click="printPage"><Icon name="plot"/>Напечатать страницу {{page}}</button>
          <p v-if="checked" role="status">Ручка поднята над первым штрихом.</p>
          <button v-else :class="requireCheck?'primary':'text-action'" :disabled="busy||printHeld" @keydown="preventHeldActivation" @click="checkStart">Подвести к началу без касания</button>
        </div>
        <div v-if="rightJob&&!showContact" class="print-actions spread-option">
          <p v-if="rightJob.error" role="alert">Правая страница {{page+1}} · {{rightJob.error}}</p>
          <p v-else-if="canSetContact&&!rightContact">Для разворота сначала выберите страницу {{page+1}}, проверьте касание справа и вернитесь к странице {{page}}.</p>
          <template v-else>
            <p><template v-if="canSetContact">Пробный режим. </template>Страницы {{page}} и {{page+1}} · {{spreadEstimate}}. Закончив слева, плоттер сам начнёт справа. Не сдвигайте тетрадь.</p>
            <button class="quiet" :disabled="busy||printHeld" @keydown="preventHeldActivation" @click="printPage($event,true)">Печатать разворот</button>
          </template>
        </div>
        <details v-if="!requireCheck" class="speed-options">
          <summary>Скорость · {{printSpeed==='fast'?'быстрая':'обычная'}}</summary>
          <div class="field"><label for="print-speed">Скорость печати</label><select id="print-speed" v-model="printSpeed" :disabled="busy">
            <option value="fast">Быстрая · 5000 мм/мин</option><option value="standard">Обычная · 1800 мм/мин</option>
          </select></div>
        </details>
      </template>
    </div>
    <form v-if="showContact&&!plotter?.busy" class="contact-form" @submit.prevent="saveContact">
      <p v-if="!paperReady||step!=='print'">Для пробы подтвердите укладку бумаги и перейдите к печати.</p>
      <p v-else-if="!probePlaced">Для пробы нужно свободное место на листе и свободная парковка.</p>
      <template v-else-if="fitting==='mount'">
        <h3>Закрепите ручку</h3>
        <p>Держатель остановился. Вставьте ручку до лёгкого касания черновика. Затяните винт без нажима, не сдвигая каретку. Уберите руки.</p>
        <button type="button" class="primary" :disabled="busy||printHeld" @keydown="preventHeldActivation" @click="fitPen('detach',$event)">Поднять ручку на месте</button>
      </template>
      <template v-else-if="fitting==='detach'">
        <h3>Кончик полностью оторвался?</h3>
        <p>Проверьте просвет над всей страницей и сгибом. Если пути нет, снимите ручку и повторите установку. При сдвиге каретки заново задайте положение.</p>
        <button type="button" class="primary" :disabled="busy||printHeld" @keydown="preventHeldActivation" @click="fitPen('fitted',$event)">Да, путь свободен · нарисовать кружок</button>
        <button type="button" class="quiet" :disabled="busy" @click="fitRun=undefined">Повторить установку</button>
      </template>
      <template v-else-if="atMark">
        <p>{{paperLabel}}. После остановки измерьте весь зазор от кончика до черновика прямо у метки. Подъём уже учтён. Уберите мерку.</p>
        <label class="field">Ход до касания, мм<input v-model.number="contact" type="number" :min="minGap" max="10" step=".1" :disabled="busy" @input="contactNote=''"></label>
        <p v-if="typeof contact==='number'&&!validContact" role="alert">Зазор вне диапазона {{minGap}}–10 мм. Не округляйте вверх. Проверьте крепление и заново настройте подъём.</p>
        <p>Ручка нарисует кружок диаметром 2 мм и вернётся в парковку.</p>
        <button type="button" class="primary" :disabled="busy||printHeld||!validContact" @keydown="preventHeldActivation" @click="probeContact">Проверить касание</button>
      </template>
      <template v-else-if="probeResult">
        <p role="status">{{plotter?.message}}</p>
        <p>Сохраните касание, только если круг замкнут, без борозды и следа на обратном пути.</p>
        <button type="submit" class="primary" :disabled="busy||!validContact" @keydown="preventHeldActivation">Сохранить касание</button>
        <button v-if="fitted" type="button" class="quiet" :disabled="busy" @click="probeRun=undefined">Повторить установку</button>
        <button v-else type="button" class="quiet" :disabled="busy||printHeld" @click="prepareContact">Подвести к метке ещё раз</button>
      </template>
      <template v-else>
        <p>{{paperLabel}}. Положите черновик на той же высоте, что и страница. Освободите путь над сгибом и зажимами.</p>
        <template v-if="!plotter?.candidate">
          <label class="confirm"><input type="checkbox" v-model="emptyHolder" :disabled="busy">Ручка снята. Пустой держатель может пройти над листом и опуститься у метки. Касания обеих сторон сбросятся.</label>
          <button type="button" class="primary" :disabled="busy||printHeld||!emptyHolder" @keydown="preventHeldActivation" @click="fitPen('mount',$event)">Подвести пустой держатель</button>
        </template>
        <p v-if="!emptyHolder">Если ручка уже закреплена и поднята, можно измерить зазор вручную. Сначала убедитесь, что кончик пройдёт над всей тетрадью.</p>
        <button v-if="!emptyHolder" type="button" :class="plotter?.candidate?'primary':'quiet'" :disabled="busy||printHeld" @keydown="preventHeldActivation" @click="prepareContact">Подвести к метке без касания</button>
      </template>
      <p v-if="contactNote" class="warning" role="alert">{{contactNote}}</p>
    </form>
    <p v-if="error" class="warning" role="alert">{{error}}</p>
    <p v-if="plotter?.phase==='park'&&!plotter.busy" role="status">{{plotter.message}}</p>
    <details v-if="plotter?.port&&!refused" class="device-options">
      <summary><span class="connection-dot" aria-hidden="true"/>{{sample?'Плоттер · Настройки и отключение':plotter.simulated?'Симулятор · без USB':'Плоттер · '+plotter.port}}</summary>
      <div class="device-menu">
        <button v-if="!parkAfterStop&&plotter.bound&&!['mount','detach'].includes(plotter.phase)&&(advanced||plotter.checked||atMark||plotter.down||plotter.phase==='stopped')" class="menu-action" :disabled="busy||!liftReady" @click="run(()=>api.Park(profile.edge,profile.depth))">Вернуть ручку в парковку</button>
        <button v-if="plotter.bound&&!plotter.simulated" class="menu-action" :disabled="busy" @click="manual('forget')">Каретку сдвинули вручную</button>
        <button v-if="canSetContact&&!sample&&!finished&&step!=='print'" class="menu-action" :disabled="busy" @click="contactOpen=!contactOpen">Настроить касание бумаги</button>
        <button v-if="sample&&canSetContact&&!finished&&step==='print'&&!needsContact" class="menu-action" :disabled="busy"
          @click="newPen">Сбросить касание и проверить заново</button>
        <button class="menu-action" :disabled="busy" @click="manual('close')">Отключить</button>
      </div>
    </details>
    <details v-if="advanced&&plotter?.operationLog" class="device-log">
      <summary>{{plotter.simulated?'Журнал симулятора':'Журнал плоттера'}}</summary><pre>{{plotter.operationLog}}</pre>
    </details>
  </section>
</template>
<style scoped>
.device-workflow,.workflow-main,.print-actions,.device-menu,.contact-form{display:grid;min-width:0;align-content:start}
.spread-option{border-top:1px solid var(--line);padding-top:.6rem}
.contact-form{gap:.65rem}
.confirm{display:flex;align-items:flex-start;gap:.7rem;cursor:pointer;font-size:.95rem;line-height:1.45}
.confirm input{flex:none;width:1.15rem;height:1.15rem;margin:.13rem 0 0;accent-color:var(--accent)}
.device-workflow{gap:1.15rem}
.workflow-main{gap:1rem}
.device-workflow h3,.device-workflow p,.device-workflow .field{margin:0}
.placement-steps{margin:0;padding-left:1.3rem;display:grid;gap:.5rem;font-size:.94rem;line-height:1.4}
.placement-steps li::marker{font-weight:700;color:var(--accent)}
.device-workflow h3{font-size:1.35rem;line-height:1.2;letter-spacing:-.025em}
.device-workflow p{font-size:.9rem;line-height:1.5;color:var(--muted)}
.workflow-main .primary{min-height:2.8rem;width:100%;border-radius:.7rem}
.print-actions{gap:.55rem}
.print-actions p,.text-action{text-align:center}
.text-action{width:fit-content;justify-self:center;color:var(--accent);font-weight:550;font-size:.88rem;padding:.5rem .3rem}
.text-action:hover,.menu-action:hover{text-decoration:underline}
.device-options{border-top:1px solid var(--line);padding-top:.9rem}
.device-options>summary,.travel-options summary,.device-menu summary,.speed-options summary{cursor:pointer;color:var(--muted);font-size:.86rem}
.speed-options>div{padding-top:.6rem}
.connection-dot{display:inline-block;background:var(--accent);width:.45rem;height:.45rem;border-radius:50%;margin:0 .45rem .1rem .15rem}
.device-menu{gap:.85rem;padding:.9rem 0 0 1rem}
.menu-action{color:var(--accent);justify-self:start;text-align:left;font-size:.88rem;padding:.15rem 0}
.device-menu details[open]>p,.device-menu details[open]>button,.travel-options[open]>label{margin-top:.65rem}
.device-log summary{color:var(--muted);font-size:.86rem;cursor:pointer}
.device-log pre{font:.78rem/1.5 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;max-height:12rem;overflow:auto;background:var(--board);padding:.7rem;border-radius:.5rem}
</style>
