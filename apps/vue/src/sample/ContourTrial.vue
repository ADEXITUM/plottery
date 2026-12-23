<script setup lang="ts">
import {ref,watch,onUnmounted} from 'vue'
import {readDrawing} from '../editor/image/decode'
import {initialThreshold,type GrayImage} from '../editor/image/trace'
import {tracePhoto} from '../editor/image/process'
import {photoThreshold} from '../editor/image/suggest'
import Icon from '../components/Icon.vue'
const props=defineProps<{landing?:boolean}>()
let image:GrayImage|undefined,frame=0,delay=0
const edges=ref(!!props.landing),detail=ref(42),threshold=ref(152),clean=ref(true),smooth=ref(true),loaded=ref(false)
let counted=false
onUnmounted(()=>{cancelAnimationFrame(frame);clearTimeout(delay)})
watch([edges,detail,threshold,clean,smooth],()=>{
  clearTimeout(delay)
  delay=window.setTimeout(()=>{if(image)render(false)},130)
})

const key='plottery.sample.contours'
const dialog=ref<HTMLDialogElement>(),canvas=ref<HTMLCanvasElement>()
const opened=ref(false),busy=ref(false),issue=ref(''),used=ref(0),shown=ref(false)
try{used.value=Math.max(0,Number(sessionStorage.getItem(key))||0)}catch{ /* In-memory counter. */ }
defineExpose({open:()=>{opened.value=true;dialog.value?.showModal()}})
async function preview(event:Event){
  const input=event.target as HTMLInputElement,file=input.files?.[0]
  input.value=''
  if(!file||busy.value||used.value>=2)return
  busy.value=true
  issue.value=''
  clearTimeout(delay)
  cancelAnimationFrame(frame)
  image=undefined
  loaded.value=shown.value=counted=false
  try{
    image=(await readDrawing(file)).image
    loaded.value=true
    threshold.value=initialThreshold(image.gray)
    await Promise.resolve()
    clearTimeout(delay)
    render(true)
  }catch(error){issue.value=error instanceof Error?error.message:'Попробуйте другое фото.'}
  finally{busy.value=false}
}
function render(animate:boolean){
  if(!image||!canvas.value)return
  cancelAnimationFrame(frame)
  issue.value=''
  try{
    const {drawing}=tracePhoto({image,mode:edges.value?'edges':'ink',region:{kind:'all'},invert:false,fast:edges.value,
      options:{clean:clean.value,smooth:smooth.value,threshold:edges.value?photoThreshold(detail.value):threshold.value,simplifyDense:true},
      labels:[],excluded:[],labelLevel:0,gap:0,strategy:'nearby'})
    const ctx=canvas.value.getContext('2d')!
    ctx.resetTransform()
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,1080,660)
    const scale=Math.min(1010/drawing.width,590/drawing.height)
    ctx.translate(540-drawing.width*scale/2,330-drawing.height*scale/2)
    ctx.scale(scale,scale)
    ctx.strokeStyle='#1c4695'
    ctx.lineWidth=2.5/scale
    ctx.lineCap='round'
    ctx.lineJoin='round'
    const lines=drawing.strokes
    let i=0
    const start=performance.now()
    const play=animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches
    function paint(){
      const end=play?Math.min(lines.length,Math.ceil(lines.length*(performance.now()-start+24)/1250)):lines.length
      ctx.beginPath()
      for(;i<end;i++){
        const line=lines[i]
        ctx.moveTo(...line[0])
        for(const point of line)ctx.lineTo(...point)
      }
      ctx.stroke()
      if(i<lines.length)frame=requestAnimationFrame(paint)
    }
    paint()
    shown.value=true
    if(!counted){
      counted=true
      used.value++
      try{sessionStorage.setItem(key,String(used.value))}catch{ /* In-memory limit. */ }
    }
  }catch(error){
    shown.value=false
    issue.value=error instanceof Error?error.message:'Измените детализацию или выберите другой режим.'
  }
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="contour-title">
    <h2 id="contour-title"><Icon name="image"/>{{landing?'Фото в рисунок':'Контур рисунка'}}</h2>
    <p v-if="!loaded&&used<2">Выберите фотографию или рисунок. Посмотрите, какие линии проведёт ручка.</p>
    <button v-if="!loaded&&used<2" class="choose" :disabled="busy" @click="($refs.file as HTMLInputElement).click()">
      <Icon name="camera"/>Выбрать фото<small>PNG или JPEG до 12 МБ</small>
    </button>
    <canvas v-show="shown" ref="canvas" width="1080" height="660" aria-label="Предпросмотр контура"/>
    <p v-if="issue" role="alert">{{issue}}</p>
    <div v-if="loaded" class="settings">
      <div class="modes"><button :aria-pressed="edges" @click="edges=true">Фото</button><button :aria-pressed="!edges" @click="edges=false">Рисунок</button></div>
      <label v-if="edges">Детализация <output>{{detail}}%</output><input type="range" v-model.number="detail" min="0" max="100" aria-label="Детализация"></label>
      <label v-else>Порог яркости <output>{{threshold}}</output><input type="range" v-model.number="threshold" min="0" max="254" aria-label="Порог яркости"></label>
      <div class="checks">
        <label><input type="checkbox" v-model="clean">Убирать мелкие точки</label>
        <label><input type="checkbox" v-model="smooth">Сглаживать линии</label>
      </div>
    </div>
    <p>Добавить рисунок на лист можно в Pro.</p>
    <p role="status">{{busy?'Ищем линии…':landing?(used>=2?'Вы использовали обе пробы.':'Можно попробовать ещё '+(2-used)+' фото.'):'Осталось просмотров в этой вкладке · '+(2-used)}}</p>
    <footer>
      <input v-if="opened" ref="file" hidden type="file" accept="image/png,image/jpeg" @change="preview"/>
      <button v-if="loaded&&used<2" class="primary" :disabled="busy" @click="($refs.file as HTMLInputElement).click()">Другое фото</button>
      <a v-if="landing&&used>=2" class="txt" href="#pro" @click="dialog?.close()">Посмотреть Pro <Icon name="arrow"/></a>
      <button class="quiet" autofocus @click="dialog?.close()">{{landing?'Закрыть':'К образцу'}}</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog{margin:auto;border:none;background:var(--surface);color:var(--text);width:min(94vw,536px);max-height:92dvh;overflow:auto;border:1px solid #8eacc24d;border-radius:22px;padding:clamp(16px,4vw,27px);box-shadow:0 32px 110px #01091389}
dialog::backdrop{background:#071022b8;backdrop-filter:blur(12px)}
p{margin:14px 0;color:var(--muted);font-size:.93rem}
[role=alert]{color:var(--danger)}
canvas{width:100%;border:1px solid var(--line);border-radius:10px}
footer{display:flex;gap:8px;flex-wrap:wrap}
h2,.checks,.checks label{display:flex;align-items:center;gap:10px}
h2{margin-bottom:18px;font-size:1.36rem}
.icon,output{color:var(--accent)}
.choose{width:100%;display:grid;place-items:center;gap:8px;padding:28px;border:1px dashed #5fccc893;background:#55e3d409;color:var(--accent);font-weight:650;border-radius:16px}
.choose:hover{background:#55e3d415}
.choose .icon{width:32px;height:32px}
.choose small{font-weight:500;color:var(--muted)}
.settings{display:grid;gap:14px;font-size:.92rem;margin-top:14px}
.modes{display:flex;padding:4px;border-radius:12px;background:var(--board)}
.modes button{flex:1;padding:8px;border-radius:9px}
.modes [aria-pressed=true]{background:var(--btn);color:var(--btn-text)}
output{float:right}
input{accent-color:var(--accent)}
input[type=range]{display:block;width:100%;margin:8px 0 0}
.checks{flex-wrap:wrap;gap:12px 22px}
footer{justify-content:flex-end}
</style>
