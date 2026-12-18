<script setup lang="ts">
import {ref} from 'vue'
import {readDrawing} from '../editor/image/decode'
import {initialThreshold,traceImage} from '../editor/image/trace'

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
  try{
    const {image}=await readDrawing(file)
    const {drawing}=traceImage(image,{clean:true,threshold:initialThreshold(image.gray),simplifyDense:true})
    const ctx=canvas.value!.getContext('2d')!
    ctx.resetTransform()
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,360,220)
    const scale=Math.min(340/drawing.width,200/drawing.height)
    ctx.translate(180-drawing.width*scale/2,110-drawing.height*scale/2)
    ctx.scale(scale,scale)
    ctx.strokeStyle='#214fc8'
    ctx.lineWidth=1.3/scale
    ctx.lineCap='round'
    ctx.beginPath()
    for(const line of drawing.strokes){
      ctx.moveTo(...line[0])
      for(const point of line)ctx.lineTo(...point)
    }
    ctx.stroke()
    shown.value=true
    used.value++
    try{sessionStorage.setItem(key,String(used.value))}catch{ /* Keep this count until reload. */ }
  }catch(error){issue.value=error instanceof Error?error.message:'Попробуйте другой рисунок.'}
  finally{busy.value=false}
}
</script>

<template>
  <dialog ref="dialog" aria-labelledby="contour-title">
    <h2 id="contour-title">Контур рисунка</h2>
    <p>Посмотрите, как перо обведёт линии. Выберите рисунок на светлом фоне в PNG или JPEG до 12 МБ.</p>
    <canvas v-show="shown" ref="canvas" width="360" height="220" aria-label="Предпросмотр контура"/>
    <p>Файл обрабатывается на устройстве. Добавить рисунок на лист можно в Pro.</p>
    <p role="status">{{busy?'Ищем линии…':'Осталось просмотров в этой вкладке · '+(2-used)}}</p>
    <p v-if="issue" role="alert">{{issue}}</p>
    <footer>
      <input v-if="opened" ref="file" hidden type="file" accept="image/png,image/jpeg" @change="preview"/>
      <button v-if="used<2" class="primary" :disabled="busy" @click="($refs.file as HTMLInputElement).click()">Выбрать рисунок</button>
      <button class="quiet" autofocus @click="dialog?.close()">К образцу</button>
    </footer>
  </dialog>
</template>

<style scoped>
dialog{margin:auto;border:none;background:var(--surface);color:var(--text);width:min(94vw,430px);border-radius:14px;padding:22px}
dialog::backdrop{background:#13213f88}
p{margin:14px 0;color:var(--muted);font-size:.93rem}
[role=alert]{color:#962717}
canvas{width:100%;border:1px solid var(--line);border-radius:10px}
footer{display:flex;gap:8px;flex-wrap:wrap}
</style>
