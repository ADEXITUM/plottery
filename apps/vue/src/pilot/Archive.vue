<script setup lang="ts">
import {computed,onMounted,ref,shallowRef,watch} from 'vue'
import {snapshot,useStudio} from '../data/store'
import {libraryFile} from '../data/library-file'
import {saveBlob} from '../rendering/exports'
import PlotterControls from '../plotter/PlotterControls.vue'
import {bed,contactPosition,topReach} from '../plotter/bed'
import {plotter,restoreInterruption,bridgeError,silencePage} from '../plotter/controller'
import {usePrintGuard} from '../plotter/print-steps'
import {listPrepared,loadPrepared,type Entry} from './prepared'

const entries=shallowRef<Entry[]>([]),selected=shallowRef<Awaited<ReturnType<typeof loadPrepared>>>()
const loading=ref(true),message=ref(''),pending=ref(false),backingUp=ref(false)
const paperReady=ref(false),sinceRun=ref(0),store=useStudio()
const {printHeld,holdPrint}=usePrintGuard()
const busy=computed(()=>pending.value||!!plotter.value?.busy)
const step=computed(()=>!plotter.value?.bound||!plotter.value.liftReady?'device':paperReady.value?'print':'paper')
const sameJob=computed(()=>!!plotter.value&&plotter.value.run>sinceRun.value&&plotter.value.jobDigest===selected.value?.entry.digest)
const job=computed(()=>selected.value?.job)
const format=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'short'})
const mm=(n:number)=>Number(n.toFixed(2))+' мм'
const date=(at:number)=>Number.isFinite(at)&&Math.abs(at)<=8640000000000000?format.format(at):''
const layout=computed(()=>{
  const page=job.value
  if(!page)return
  const {clip,face,paper,strokes,inkTop=topReach}=page
  const [[x,y],[right,bottom]]=paper
  const w=right-x,h=bottom-y
  const turned=face==='lower'||face==='upper'
  const target=contactPosition(turned?{w:h,h:w}:{w,h},{x,y,rotated:turned,turn:'left'},clip,inkTop)
  const probe=target&&JSON.stringify({center:[target.x,target.y],clip,paper,face,inkTop})
  const left=Math.min(0,x)-6,top=Math.min(0,y)-6
  const box=[left,top,Math.max(right,bed.w)-left+6,Math.max(bottom,bed.h)-top+6].join(' ')
  const path=strokes.map(stroke=>'M'+stroke.join(' ')).join('')
  const steps=[turned?'Поверните тетрадь верхом влево. '+(face==='upper'?'Правая страница сверху.':'Левая страница снизу.'):
    face?'На сетке '+(face==='upright-left'?'левая':'правая')+' страница. Под вторую поставьте опору.':
    'Совместите лист с контуром на схеме.',
    'От верхнего левого угла сетки до угла страницы по X '+mm(x)+', по Y '+mm(y)+'.',
    'Проверьте зажим и путь ручки до парковки справа вверху.']
  return {x,y,w,h,box,turned,steps,target,probe,path,first:strokes[0][0]}
})

onMounted(async()=>{
  restoreInterruption()
  try{entries.value=await listPrepared()}
  catch{message.value='Не удалось прочитать готовые страницы. Проверьте доступ к хранилищу браузера.'}
  finally{loading.value=false}
})
function reset(){
  sinceRun.value=plotter.value?.run??0
  paperReady.value=false
  holdPrint()
}
watch(plotter,status=>{
  if(!status?.bound||!status.liftReady||status.phase==='error'||/stopped$/i.test(status.phase))reset()
})
async function open(entry:Entry){
  if(busy.value||loading.value)return
  message.value=''
  loading.value=true
  try{
    selected.value=await loadPrepared(entry)
    reset()
  }catch{message.value='Сохранённая страница не прошла проверку. Печать заблокирована.'}
  finally{loading.value=false}
}
function close(acknowledge=true){
  if(busy.value)return
  if(acknowledge)silencePage()
  selected.value=undefined
  reset()
}
function makeJob(){
  if(!selected.value)throw Error('Сначала выберите страницу.')
  return selected.value.raw
}
async function backup(){
  message.value=''
  backingUp.value=true
  try{
    await store.start()
    if(store.saveError||store.documentSaveError)throw Error()
    const file=await libraryFile(snapshot(store.state))
    await saveBlob(file,'Plottery-'+new Date().toISOString().slice(0,10)+'.plottery-library')
  }catch{message.value='Не удалось собрать копию библиотеки. Проверьте хранилище браузера.'}
  finally{backingUp.value=false}
}
</script>

<template>
  <main class="archive">
    <header>
      <strong>Plottery</strong>
      <a v-if="!busy" href="/?account=archive">В аккаунт</a>
    </header>
    <p v-if="message||(!selected&&bridgeError)" role="alert">{{message||bridgeError}}</p>
    <template v-if="selected&&job&&layout">
      <button class="quiet" :disabled="busy" @click="close()">← К списку</button>
      <h1>{{selected.entry.title}}</h1>
      <p>Страница {{job.page.number}} из {{job.page.total}} · {{selected.entry.speed==='fast'?'быстрая':'обычная'}} скорость</p>
      <div class="replay">
        <figure>
          <svg :viewBox="layout.box" role="img" aria-label="Границы бумаги и штрихи на сетке плоттера">
            <defs><pattern id="bed" :width="bed.grid" :height="bed.grid" patternUnits="userSpaceOnUse"><path :d="'M'+bed.grid+' 0H0V'+bed.grid" stroke="#b7bfca" fill="none" stroke-width=".5"/></pattern></defs>
            <rect :width="bed.w" :height="bed.h" fill="#e9eef4" stroke="#6d7c8e" stroke-width=".6"/>
            <rect :x="layout.x" :y="layout.y" :width="layout.w" :height="layout.h" fill="#fff" stroke="#3a6a96" stroke-width=".65"/>
            <rect :width="bed.w" :height="bed.h" fill="url(#bed)"/>
            <path :d="layout.path" stroke="#24374f" fill="none" stroke-width=".35"/>
            <circle v-if="layout.target" :cx="layout.target.x" :cy="layout.target.y" r="2" fill="#cb561a"/>
            <circle :cx="layout.first[0]" :cy="layout.first[1]" r="2" fill="#19845e"/>
          </svg>
          <figcaption>Шаг сетки {{bed.grid}} мм · зелёная точка у первого штриха<span v-if="layout.target">, оранжевая — проба касания</span></figcaption>
        </figure>
        <aside>
          <PlotterControls :key="selected.entry.id" :replay-speed="selected.entry.speed" :advanced="false"
            single-page :profile="job.clip" :face="job.face??''" :side="job.page.side" ready problem=""
            :page="job.page.number" :pages="{count:job.page.total}" :strokes="job.strokes" :make-job="makeJob"
            :contact-probe="layout.probe" :same-job="sameJob" :paper-ready="paperReady" :print-held="printHeld"
            :step="step" placement-heading="Укладка бумаги" :placement-steps="layout.steps" :turned-spread="layout.turned"
            @confirm-paper="holdPrint();paperReady=true" @pending="pending=$event" @done="close(false)"
            @step="reset" @hold-print="reset"/>
        </aside>
      </div>
    </template>
    <template v-else>
      <h1>Готовые страницы</h1>
      <p>Здесь можно повторить печать на этом устройстве, даже если срок Pro закончился. Штрихи, положение и скорость останутся прежними.</p>
      <section aria-label="Сохранённые задания">
        <p v-if="loading" role="status">Проверяем архив…</p>
        <p v-else-if="!entries.length">Пока пусто. Страницы появятся здесь при отправке на плоттер из студии.</p>
        <article v-for="item in entries" :key="item.id">
          <div><h2>{{item.title}}</h2><p>Страница {{item.page}} из {{item.total}} · {{date(item.at)}} · {{item.speed==='fast'?'быстрая':'обычная'}} скорость</p></div>
          <button class="primary" :disabled="loading" @click="open(item)">Повторить печать</button>
        </article>
      </section>
      <section>
        <h2>Резервная копия библиотеки</h2>
        <p>Файл содержит исходники, почерки и историю печати. Готовые задания для точного повтора остаются в этом браузере.</p>
        <button class="quiet" :disabled="backingUp" @click="backup">{{backingUp?'Собираем копию…':'Скачать библиотеку'}}</button>
      </section>
    </template>
  </main>
</template>

<style scoped>
.archive{display:block;width:min(920px,92vw);margin:0 auto;padding:24px 0 60px;overflow-wrap:anywhere}
header,article{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap}
header{padding-bottom:18px;margin-bottom:26px;border-bottom:1px solid var(--line);font-size:1.25rem}
a{font-size:.95rem;color:var(--accent)}
h1{font-size:clamp(1.5rem,4vw,2.1rem);line-height:1.2;margin-top:18px;letter-spacing:-.03em}
p,figcaption{color:var(--muted);max-width:66ch;margin-top:8px}
p[role=alert]{color:#9b3510;background:#ffede4;padding:12px;border-radius:10px}
aside{min-width:0;margin-top:22px}
section,figure{background:var(--surface);border:1px solid var(--line);border-radius:16px;margin:22px 0 0;padding:20px}
article+article{border-top:1px solid var(--line);margin-top:16px;padding-top:16px}
article>div{min-width:0;flex:1 1 230px}
article p,figcaption{font-size:.87rem}
section>.quiet{margin-top:16px}
.replay{display:grid;grid-template-columns:1fr minmax(300px,42%);gap:20px;align-items:start}
figure{text-align:center}
svg{display:block;max-height:54vh;width:100%}
@media(max-width:700px){.replay{grid-template-columns:1fr;gap:0}figure svg{max-height:30vh}}
</style>
