<script setup lang="ts">
import {computed,nextTick,onMounted,provide,ref,shallowRef,watch} from 'vue'
import {track} from '../pilot/track'
import Icon from '../components/Icon.vue'
import {contactPosition,defaultBed,travel} from '../plotter/bed'
import {samplePlacement} from './placement'
import {controllerKey,createController,jobDigest} from '../plotter/controller'
import HelpRequest from '../pilot/HelpRequest.vue'
import ClampScene from '../plotter/ClampScene.vue'
import PlacementGuide from '../plotter/PlacementGuide.vue'
import PlotterControls from '../plotter/PlotterControls.vue'
import {usePrintGuard} from '../plotter/print-steps'
import {usbSupported} from '../plotter/web'
import {saveBlob} from '../rendering/exports'
import {size} from '../rendering/pages'
import {type SampleCard,sampleVersion} from './card'
import {checked,parked,type Snapshot} from './sample-status'

const props=defineProps<{card?:SampleCard;editing:boolean;fromHome?:boolean}>()
const emit=defineEmits<{busy:[value:boolean];completed:[];verified:[];leave:[]}>()
const controller=createController('plottery.sample.usb-interrupted')
provide(controllerKey,controller)
const {plotter,commands,bridgeError,dismissedPlotterRun,silencePage}=controller
controller.restoreInterruption()
const dialog=ref<HTMLDialogElement>(),card=shallowRef<SampleCard>(),guide=ref(false)
const pending=ref(false),closing=ref(false),paperReady=ref(false)
const discovery=ref(!!props.fromHome)
const pilot=import.meta.env.VITE_EDITION==='demo'
const passed=computed(()=>discovery.value&&!busy.value&&plotter.value?.port&&plotter.value.phase!=='error'&&(!plotter.value.candidate||plotter.value.liftReady))
const verifySize=ref(false),model=ref(false),clear=ref(false)
let returning=false
function enter(){
  if(!passed.value)return
  discovery.value=false
  verifySize.value=true
  dialog.value?.close()
  snapshot.value=card.value=undefined
  emit('busy',false)
  emit('verified')
  window.scrollTo(0,0)
}
function home(){
  returning=true
  void close()
}
const desktopRequired=import.meta.env.VITE_EDITION==='demo'&&!usbSupported()
const studioLink=location.origin+'/studio/?sample'
const copied=ref('')
async function copyLink(){
  try{await navigator.clipboard.writeText(studioLink);copied.value='Ссылка скопирована. Настройки остаются на этом устройстве.'}
  catch{copied.value=studioLink}
}
const {printHeld,holdPrint}=usePrintGuard()
const busy=computed(()=>pending.value||closing.value||plotter.value?.busy)
const step=computed(()=>{
  const s=plotter.value
  if(!s?.port||!s.bound||!s.liftReady)return 'device'
  return paperReady.value?'print':'paper'
})
const layout=computed(()=>{
  const sample=card.value
  if(!sample)return
  const guide=samplePlacement(sample.pages.paper(0))
  if(!guide)return
  const {page,placement,active:rect}=guide
  const sheet=size(page)
  const target=contactPosition(sheet,placement,defaultBed)
  if(!target)return
  const {x,y,w,h}=rect
  const [firstX,firstY]=sample.points[0][0]
  const start={x:firstX-x,y:firstY-y}
  const marker={left:start.x/w*100+'%',top:start.y/h*100+'%'}
  return {guide,start,marker,probe:JSON.stringify({face:'',center:[target.x,target.y],paper:[[x,y],[x+w,y+h]],clip:defaultBed})}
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
  if(!s.port)verifySize.value=model.value=clear.value=false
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
// Capture success before the disconnect replaces the final status.
let completed=false
function finish(){
  dialog.value?.close()
  closing.value=guide.value=paperReady.value=false
  snapshot.value=card.value=checkedRun.value=printRun.value=undefined
  emit('busy',false)
  if(completed)emit('completed')
  completed=false
  if(returning)location.assign('/')
  emit('leave')
}
async function close(){
  if(busy.value)return
  completed=plotter.value?.phase==='print'&&sameJob.value
  if(!plotter.value?.port)return finish()
  closing.value=true
  silencePage()
  try{
    await commands.Manual(JSON.stringify({action:'close'}))
    if(!plotter.value?.port&&!plotter.value?.busy&&closing.value)finish()
  }catch{
    closing.value=returning=false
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
  if(/профиль контроллера|не подтверждена настройка|настроек GRBL/.test(problem))return ['incompatible','Это точно порт плоттера? Проверьте подключение и выберите порт заново. Команды движения недоступны, пока параметры устройства не совпадут. Можно предложить добавить модель.']
  if(problem.includes('отменён'))return ['cancelled','Выберите порт снова, когда подключите плоттер.']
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
    'Профиль · '+(!s?.port?'не подтверждён':s.candidate?'пробный':'1.3a.20221114')+' · '+travel.width+' × '+travel.height+' мм',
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
onMounted(()=>{
  if(props.fromHome&&props.card){void open();return}
  if(import.meta.env.VITE_EDITION==='demo'&&new URLSearchParams(location.search).get('sample')==='print'){
    history.replaceState(null,'','/studio/?sample')
    void open()
  }
})
</script>

<template>
  <div class="sample-print">
    <template v-if="desktopRequired">
      <button class="primary" @click="copyLink"><Icon name="clipboard"/>Скопировать ссылку на пробу</button>
      <small role="status">{{copied||'Для печати нужен Chrome или Edge на компьютере'}}</small>
    </template>
    <template v-else>
      <button class="primary" :disabled="!props.card||editing||!!card" @click="open"><Icon name="plot"/>Напечатать образец</button>
      <small v-if="plotter?.port&&!card">Плоттер подключён · <button class="link-btn" :disabled="busy" @click="close">Отключить</button></small>
      <small v-else>USB · Chrome или Edge на компьютере</small>
    </template>
    <p v-if="!card&&bridgeError" role="alert">{{bridgeError}}</p>
    <dialog ref="dialog" class="usb-dialog" aria-labelledby="usb-title" @cancel.stop.prevent="close"
      @keydown.capture="blockHeld" @click.capture="blockDouble">
      <header>
        <h2 id="usb-title">{{discovery?'Проверка совместимости':'Печать образца'}}</h2>
        <button class="dismiss" :disabled="busy" aria-label="Закрыть печать" @click="close">×</button>
      </header>
      <div v-if="passed" class="success" role="status">
        <svg viewBox="0 0 100 100" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="50" cy="50" r="43" pathLength="1" transform="rotate(-90 50 50)"/>
          <path d="M29 51l14 14 29-31" pathLength="1"/>
        </svg>
        <h3>Ура, подходит!</h3>
        <p>{{plotter?.candidate?'Обе пробы прошли успешно. Перед печатью сверьте размеры рабочего поля.':'Ваш плоттер распознан.'}} Хотите попробовать его в Студии?</p>
        <button class="primary" @click="enter">Да, открыть Студию</button>
        <button class="link-btn" @click="home">На главную</button>
      </div>
      <div v-else-if="verifySize&&card&&plotter?.port" class="size-check">
        <h3>Подготовьте плоттер</h3>
        <label><input type="checkbox" v-model="model">Мой плоттер с продольной кареткой. Ход от верхнего правого упора — {{travel.width}} мм влево и {{travel.height}} мм вниз.</label>
        <label><input type="checkbox" v-model="clear">Зажим снят. Путь каретки свободен.</label>
        <button class="primary" :disabled="!model||!clear||busy" @click="verifySize=false">Продолжить</button>
        <details><summary>У меня другие размеры</summary><p>Пропустите печать образца. В Студии Pro перед выбором порта откройте «Настроить ход каретки» и укажите свои размеры.</p><HelpRequest/></details>
        <details><summary>Как снять зажим?</summary><ClampScene/><p>Отключите питание и снимите левый зажим по инструкции к плоттеру. Затем подключитесь заново.</p></details>
      </div>
      <template v-else-if="card&&layout">
        <ol v-if="!discovery" class="progress-steps" aria-label="Подготовка печати">
          <li v-for="(label,key) in {device:'Плоттер',paper:'Бумага',print:'Печать'}" :key="key" :aria-current="step===key?'step':undefined">{{label}}</li>
        </ol>
        <div v-if="!discovery&&step==='device'&&!plotter?.port&&!busy" class="paper-intro">
          <div aria-hidden="true" v-html="card.preview.outerHTML"/>
          <div>Пробный лист
            <button class="link-btn" @click="guide=true"><Icon name="box"/>Как уложить лист</button>
          </div>
        </div>
        <PlacementGuide v-if="guide" v-bind="layout.guide" @close="guide=false"/>
        <PlotterControls sample :discover="discovery" :advanced="false" single-page :profile="defaultBed" face="" :ready="!!snapshot&&!error"
          :problem="error" :page="1" :pages="card.pages" :strokes="card.points" :make-job="request"
          :contact-probe="layout.probe" :same-job="sameJob" :paper-ready="paperReady" :print-held="printHeld"
          :step="step" :placement-heading="layout.guide.heading" :placement-steps="layout.guide.steps" :turned-spread="false"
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
      <details v-if="card&&!busy&&!discovery&&!plotter?.port&&!desktopRequired" class="usb-help">
        <summary>Как снять зажим и закрепить лист?</summary>
        <ClampScene/>
        <p><strong>Совет.</strong> Штатный зажим слева может мешать каретке. Отключите питание и снимите его по инструкции к плоттеру.</p>
      </details>
      <details v-if="card&&!busy&&!plotter?.port&&!desktopRequired" class="usb-help">
        <summary>Нет порта в списке?</summary>
        <p>Проверьте питание и USB-кабель с передачей данных. Закройте другие программы и вкладки с плоттером. Проверьте драйвер вашей модели, затем снова выберите порт.</p>
      </details>
      <HelpRequest v-if="pilot&&!busy&&failure"/>
      <details v-if="card&&!busy&&!passed&&!verifySize" class="usb-report">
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
.progress-steps{display:flex;list-style:none;counter-reset:step;margin:0 0 15px;padding:0;gap:6px}
.progress-steps li{flex:1;display:flex;align-items:center;gap:6px;color:var(--muted);font-weight:650;font-size:.8rem}
.progress-steps li::before{counter-increment:step;content:counter(step);display:grid;place-items:center;border-radius:50%;width:24px;height:24px;background:var(--board)}
.progress-steps [aria-current]{color:var(--accent)}
.progress-steps [aria-current]::before{background:var(--btn);color:var(--btn-text)}
.paper-intro{display:flex;align-items:center;gap:14px;font-size:.84rem;font-weight:600;padding:12px;background:var(--board);border-radius:10px;margin-bottom:12px}
.paper-intro>div:first-child{width:24%;transform:rotate(-3deg)}
.paper-intro :deep(svg:not(.icon)){width:100%;height:auto;display:block}
.paper-intro button{display:flex;align-items:center;gap:5px;padding-inline:0;font-size:.82rem}
@media(max-width:399px){.progress-steps li{font-size:.74rem;gap:4px}.progress-steps li::before{height:19px;width:19px}}
.sample-print>button{display:flex;justify-content:center;align-items:center;gap:.5rem;min-height:2.8rem}
.sample-print>small{text-align:center;color:var(--muted);font-size:.8rem;overflow-wrap:anywhere}
.sample-print>small[role=status]{max-width:300px;justify-self:center}
.usb-dialog{width:min(30rem,calc(100% - 1rem));max-height:calc(100dvh - 2rem);padding:clamp(1rem,4vw,1.5rem);border-radius:1.1rem;border:1px solid var(--line);background:var(--surface);color:var(--text);text-align:left;overflow-wrap:anywhere}
.usb-dialog::backdrop{background:#040e20a8;backdrop-filter:blur(12px)}
.usb-help:has(figure) p{border:1px solid #41cbb87a;color:var(--text);border-radius:12px;padding:14px;line-height:1.6}
.usb-dialog>header{display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem;padding-bottom:.75rem;border-bottom:1px solid var(--line)}
.usb-dialog>header h2{font-size:1rem;color:var(--muted)}
.dismiss{font-size:1.5rem;width:2rem;height:2rem;display:grid;place-content:center}
.start-map{display:grid;grid-template-columns:44% 1fr;align-items:center;gap:1rem}
.start-sheet{position:relative;box-shadow:0 1px 5px #14223625;border:1px solid var(--line)}
.start-sheet :deep(svg){width:100%;height:auto;display:block}
.start-sheet i{position:absolute;width:.8rem;height:.8rem;border-radius:50%;background:#cc3e1b;border:2px solid white;box-shadow:0 0 0 1px #cc3e1b;transform:translate(-50%,-50%)}
.usb-dialog>p,.usb-dialog details{margin-top:1rem;font-size:.9rem}
.usb-dialog details{color:var(--muted);font-size:.85rem}
.usb-dialog summary{cursor:pointer;width:fit-content}
.usb-dialog details p{margin-top:.75rem}
.usb-report pre{white-space:pre-wrap;font:inherit;background:var(--board);padding:.75rem;border-radius:.6rem}
.success,.size-check{display:grid;gap:16px;line-height:1.55}
.success{text-align:center;padding:6px 10px 2px}
.success svg{width:96px;margin:auto;color:var(--accent);filter:drop-shadow(0 0 15px #56ffe06b)}
.success h3{font-size:1.8rem;letter-spacing:-.04em;line-height:1.2}
.success p,.size-check p{color:var(--muted)}
.success .primary,.size-check .primary{padding:14px}
.size-check label{display:flex;gap:12px}
.size-check input{flex:none;margin-top:4px;width:18px;height:18px;accent-color:var(--accent)}
.size-check details{margin:0}
@media(prefers-reduced-motion:no-preference){
  .success svg>*{stroke-dasharray:1;animation:draw .72s ease-in-out both}
  .success svg path{animation-delay:.54s;animation-duration:.4s}
  .success h3,.success p{animation:appear .5s .45s both}
}
@keyframes draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes appear{from{opacity:0;transform:translateY(6px)}}
</style>
