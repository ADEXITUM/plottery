<script setup lang="ts">
import {computed,nextTick,provide,ref,shallowRef,watch} from 'vue'
import {track} from '../pilot/track'
import Icon from '../components/Icon.vue'
import {contactPosition,defaultBed,onBed,travel} from '../plotter/bed'
import {controllerKey,createController,jobDigest} from '../plotter/controller'
import PlacementGuide from '../plotter/PlacementGuide.vue'
import PlotterControls from '../plotter/PlotterControls.vue'
import {usePrintGuard} from '../plotter/print-steps'
import {usbSupported} from '../plotter/web'
import {saveBlob} from '../rendering/exports'
import {size} from '../rendering/pages'
import {type SampleCard,sampleVersion} from './card'
import {checked,parked,type Snapshot} from './sample-status'

const props=defineProps<{card?:SampleCard;editing:boolean}>()
const emit=defineEmits<{busy:[value:boolean]}>()
const controller=createController('plottery.sample.usb-interrupted')
provide(controllerKey,controller)
const {plotter,commands,bridgeError,dismissedPlotterRun,silencePage}=controller
controller.restoreInterruption()
const dialog=ref<HTMLDialogElement>(),card=shallowRef<SampleCard>(),guide=ref(false)
const pending=ref(false),closing=ref(false),paperReady=ref(false)
const {printHeld,holdPrint}=usePrintGuard()
const busy=computed(()=>pending.value||closing.value||plotter.value?.busy)
const step=computed(()=>{
  const s=plotter.value
  if(!s?.port||!s.bound||!s.liftReady)return 'device'
  return paperReady.value?'print':'paper'
})
const heading='Положите A5 горизонтально'
const layout=computed(()=>{
  const sample=card.value
  if(!sample)return
  const page=sample.pages.paper(0),placement=page.bedPlacement
  if(!placement)return
  const sheet=size(page),rect=onBed({x:0,y:0,...sheet},sheet,placement)
  const target=contactPosition(sheet,placement,defaultBed)
  if(!target)return
  const {x,y,w,h}=rect
  const [firstX,firstY]=sample.points[0][0]
  const start={x:firstX-x,y:firstY-y}
  const marker={left:start.x/w*100+'%',top:start.y/h*100+'%'}
  return {page,placement,rect,start,marker,steps:[
    'Совместите левый край листа с левой границей сетки.',
    'Отступите от верха сетки '+y+' мм до верхнего края листа.',
    'Закрепите лист без зажима. Уберите руки и проверьте свободный ход каретки.',
  ],probe:JSON.stringify({face:'',center:[target.x,target.y],paper:[[x,y],[x+w,y+h]],clip:defaultBed})}
})

// Freeze the exact visible card until disconnection. A stale success, another
// operation or the last transmitted stroke cannot unlock a print or a repeat.
const snapshot=shallowRef<Snapshot>(),checkedRun=ref<number>(),printRun=ref<number>()
const error=ref(''),deviceProblem=ref('')
const sameJob=computed(()=>{
  const s=plotter.value,job=snapshot.value
  if(!s||!job||!paperReady.value)return false
  return (s.run===checkedRun.value&&checked(s,job))||(s.run===printRun.value&&parked(s,job))
})
function nextRun(){return (plotter.value?.run??0)+1}
function confirmPaper(){
  if(step.value!=='paper'||busy.value||!snapshot.value)return
  holdPrint()
  dismissedPlotterRun.value=plotter.value?.run
  paperReady.value=true
}
function replacePaper(){
  holdPrint()
  paperReady.value=false
  checkedRun.value=printRun.value=undefined
}
function request(){
  if(!snapshot.value||card.value!==props.card||!paperReady.value||props.editing)
    throw Error('Лист изменился. Закройте печать и проверьте образец заново.')
  return snapshot.value.raw
}
watch(plotter,s=>{
  if(!s||s.busy)return
  if(s.port)track('usb')
  if(s.phase==='print'&&sameJob.value)track('printed')
  if(closing.value&&!s.port)return finish()
  if(!s.bound||s.phase==='error'||s.phase.toLowerCase().endsWith('stopped'))replacePaper()
  if((s.phase==='preview'||s.phase==='print')&&paperReady.value&&!sameJob.value){
    silencePage()
    error.value='Положение или задание не подтверждено. Проверьте плоттер и подключитесь заново.'
    replacePaper()
  }
  if(s.phase==='preview'||s.phase==='contact')holdPrint()
})
async function open(){
  const source=props.card
  if(!source||props.editing||card.value)return
  error.value=deviceProblem.value=''
  card.value=source
  emit('busy',true)
  dialog.value?.showModal()
  if(!usbSupported())return
  try{
    const digest=await jobDigest(source.job)
    if(card.value===source)snapshot.value={raw:source.job,digest,count:source.strokes,port:'Web Serial',first:source.points[0][0]}
  }catch{error.value='Не удалось проверить образец. Обновите страницу в Chrome или Edge.'}
}
function finish(){
  dialog.value?.close()
  closing.value=guide.value=paperReady.value=false
  snapshot.value=card.value=checkedRun.value=printRun.value=undefined
  emit('busy',false)
}
async function close(){
  if(busy.value)return
  if(!plotter.value?.port)return finish()
  closing.value=true
  silencePage()
  try{
    await commands.Manual(JSON.stringify({action:'close'}))
    if(!plotter.value?.port&&!plotter.value?.busy&&closing.value)finish()
  }catch{
    closing.value=false
    error.value='Отключение не подтверждено. Проверьте плоттер и закройте вкладку.'
  }
}

// The export is a whitelist of fixed labels. Never interpolate controller
// messages, a port name, user agent, coordinates, the job digest or handwriting.
const failure=computed(()=>error.value||deviceProblem.value||bridgeError.value||
  (plotter.value?.phase==='error'?plotter.value.message:''))
const diagnosis=computed(()=>{
  if(!usbSupported())return ['web-serial-unavailable','']
  const problem=failure.value
  if(!problem)return ['','']
  if(problem.includes('1.3a.20221114'))return ['incompatible','Сверьте модель и версию прошивки. Для другого устройства проба недоступна.']
  if(problem.includes('отменён'))return ['cancelled','Выберите порт снова, когда подключите BtWriter.']
  if(problem.includes('разрешения'))return ['denied','Проверьте разрешение для последовательных портов в настройках сайта.']
  if(problem.includes('другой вкладкой'))return ['occupied','']
  if(!plotter.value?.port)return ['connection','Проверьте кабель, положение ручки и подключитесь заново.']
  return ['operation','Проверьте положение ручки и укладку. При сомнениях отключите плоттер и повторите настройку.']
})
watch(failure,problem=>{if(problem)track('usbError')})
const report=computed(()=>{
  const s=plotter.value
  const state=diagnosis.value[0]||(s?.phase==='print'&&sameJob.value?'parked':
    s?.phase.toLowerCase().endsWith('stopped')?'stopped':s?.port?'connected':'disconnected')
  return [
    'Plottery · образец v'+sampleVersion,
    'Профиль · BtWriter 1.3a.20221114 · '+travel.width+' × '+travel.height+' мм',
    'Этап · '+step.value,
    'Результат · '+state,
    'Привязка · '+(s?.bound?'да':'нет'),
    'Подъём · '+(s?.liftReady?'да':'нет'),
    'Укладка · '+(paperReady.value?'да':'нет'),
  ].join('\n')
})
function download(){
  void saveBlob(new Blob([report.value],{type:'text/plain;charset=utf-8'}),'plottery-usb.txt')
}
function blockHeld(event:KeyboardEvent){
  if(event.repeat&&(event.key==='Enter'||event.key===' '))event.preventDefault()
}
function blockDouble(event:MouseEvent){
  if(event.detail>1&&!(event.target as Element).closest('.stop-print'))event.stopPropagation()
}
watch(()=>plotter.value?.busy,async moving=>{
  if(moving){await nextTick();dialog.value?.scrollTo(0,0)}
})
</script>

<template>
  <div class="sample-print">
    <button class="primary" :disabled="!props.card||editing||!!card" @click="open"><Icon name="plot"/>Напечатать образец</button>
    <small>BtWriter · USB · Chrome или Edge на компьютере</small>
    <p v-if="!card&&bridgeError" role="alert">{{bridgeError}}</p>
    <dialog ref="dialog" class="usb-dialog" aria-labelledby="usb-title" @cancel.stop.prevent="close"
      @keydown.capture="blockHeld" @click.capture="blockDouble">
      <header>
        <h2 id="usb-title">Печать образца · A5</h2>
        <button class="dismiss" :disabled="busy" aria-label="Закрыть печать" @click="close">×</button>
      </header>
      <template v-if="card&&layout">
        <PlacementGuide v-if="guide" :page="layout.page" :steps="layout.steps" :placement="layout.placement" :heading="heading" :active="layout.rect" @close="guide=false"/>
        <PlotterControls sample :advanced="false" single-page :profile="defaultBed" face="" :ready="!!snapshot&&!error"
          :problem="error" :page="1" :pages="card.pages" :strokes="card.points" :make-job="request"
          :contact-probe="layout.probe" :same-job="sameJob" :paper-ready="paperReady" :print-held="printHeld"
          :step="step" :placement-heading="heading" :placement-steps="layout.steps" :turned-spread="false"
          @confirm-paper="confirmPaper" @guide="guide=true" @hold-print="replacePaper" @done="close"
          @checking="checkedRun=nextRun()" @requested="printRun=nextRun();track('start')"
          @pending="pending=$event" @problem="deviceProblem=$event">
          <template #start="{checked:atStart}">
            <div class="start-map">
              <div aria-hidden="true" class="start-sheet">
                <div v-html="card.preview.outerHTML"/>
                <i :style="layout.marker"/>
              </div>
              <p>{{atStart?'Сверьте точку над листом.':'Ручка поедет к метке над листом.'}}
                От левого края {{Math.round(layout.start.x)}} мм, сверху {{Math.round(layout.start.y)}} мм.</p>
            </div>
          </template>
        </PlotterControls>
      </template>
      <p v-else-if="card" role="alert">Не удалось разместить лист. Закройте печать и проверьте образец.</p>
      <p v-if="error" role="alert">{{error}}</p>
      <p v-if="!busy&&diagnosis[1]" class="hint">{{diagnosis[1]}}</p>
      <details v-if="card&&!busy" class="usb-report">
        <summary>Отчёт для поддержки</summary>
        <p>В файле будут только эти сведения. Отправить файл можно самостоятельно.</p>
        <pre>{{report}}</pre>
        <button class="quiet" @click="download">Скачать отчёт</button>
      </details>
    </dialog>
  </div>
</template>

<style scoped>
.sample-print{display:grid;gap:.45rem}
.sample-print>button{display:flex;justify-content:center;align-items:center;gap:.5rem;min-height:2.8rem}
.sample-print>small{text-align:center;color:var(--muted);font-size:.8rem}
.usb-dialog{width:min(30rem,calc(100% - 1rem));max-height:calc(100dvh - 2rem);padding:clamp(1rem,4vw,1.5rem);border-radius:1.1rem;border:1px solid var(--line);background:var(--surface);color:var(--text);text-align:left;overflow-wrap:anywhere}
.usb-dialog::backdrop{background:rgb(19 41 43 / .45)}
.usb-dialog>header{display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;padding-bottom:.75rem;border-bottom:1px solid var(--line)}
.usb-dialog>header h2{font-size:1rem;color:var(--muted)}
.dismiss{font-size:1.5rem;width:2rem;height:2rem;display:grid;place-content:center}
.start-map{display:grid;grid-template-columns:44% 1fr;align-items:center;gap:1rem}
.start-sheet{position:relative;box-shadow:0 1px 5px #14223625;border:1px solid var(--line)}
.start-sheet :deep(svg){width:100%;height:auto;display:block}
.start-sheet i{position:absolute;width:.8rem;height:.8rem;border-radius:50%;background:#cc3e1b;border:2px solid white;box-shadow:0 0 0 1px #cc3e1b;transform:translate(-50%,-50%)}
.usb-dialog>p,.usb-report{margin-top:1rem;font-size:.9rem}
.usb-report{color:var(--muted);font-size:.85rem}
.usb-report summary{cursor:pointer;width:fit-content}
.usb-report p{margin-top:.75rem}
.usb-report pre{white-space:pre-wrap;font:inherit;background:var(--board);padding:.75rem;border-radius:.6rem}
</style>
