<script setup lang="ts">
import {computed,ref,onBeforeUnmount,shallowRef} from 'vue'
import {available} from '../editor/lecture-ai'
import {comparisonSheet,comparePhoto} from './compare-photo'
import {engine} from './engine'
import {photoLines,matchPhoto} from './photo.js'
import type {Hand} from '../data/model'

const emit=defineEmits<{choose:[hand:Hand]}>()
const rows=ref<{canvas:HTMLCanvasElement;src:string;checked:boolean;text:string}[]>([])
const fitting=ref(false),firstOnly=ref(false)
const baseline=shallowRef<Hand>()
const selected=computed(()=>rows.value.filter(r=>r.checked))
const progress=ref(-1),error=ref(''),hands=ref<Hand[]>([])
const phrase=ref('Утро в городе. Пишу пару строк, чтобы сравнить буквы и расстояния между словами.')
const ai=shallowRef<Awaited<ReturnType<typeof comparePhoto>>>()
const sheet=ref(''),waiting=ref(false),preparing=ref(false)
const results=computed(()=>(firstOnly.value&&baseline.value?[baseline.value]:ai.value?[ai.value.hand,...hands.value]:hands.value).map(hand=>{
  const {page}=engine.render(phrase.value.trim()||'Пример почерка',hand,{wrap:true,width:780} as Parameters<typeof engine.render>[2])
  return {hand,svg:page.outerHTML}
}))
let controller=new AbortController()
onBeforeUnmount(()=>controller.abort())
function stop(){
  controller.abort();progress.value=-1;waiting.value=false;preparing.value=false
}
async function compare(send:boolean){
  controller.abort();controller=new AbortController()
  const task=controller
  const {signal}=task
  error.value=''
  const timer=setTimeout(()=>{task.abort();error.value='Истекло время ожидания.'},90000)
  try{
    if(!send){
      preparing.value=true
      if(!await available(signal))throw Error('Для сравнения с ИИ нужен подключённый сервер. Локальный подбор доступен.')
      const image=await comparisonSheet(selected.value.map(row=>row.canvas),hands.value)
      if(!signal.aborted)sheet.value=image
    }else{
      waiting.value=true
      ai.value=await comparePhoto(sheet.value,hands.value,signal)
      sheet.value=''
    }
  }catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:'Не удалось сравнить образцы.'}
  finally{
    clearTimeout(timer)
    if(signal===controller.signal){waiting.value=preparing.value=false}
  }
}
async function load(event:Event){
  const input=event.target as HTMLInputElement,files=Array.from(input.files??[])
  if(!files.length)return
  input.value=''
  controller.abort();controller=new AbortController()
  const {signal}=controller
  hands.value=[];error.value='';fitting.value=true
  try{
    for(const file of files){
      const bitmap=await createImageBitmap(file)
      try{
        if(signal.aborted)return
        const lines=photoLines(bitmap)
        const count=selected.value.length
        const take=Math.min(6-count,files.length===1?3:Math.ceil(6/files.length))
        rows.value.push(...lines.map((canvas,i)=>({canvas,checked:i<take,text:'',src:canvas.toDataURL()})))
        if(!lines.length)error.value='Не удалось отделить строки. Обрежьте снимок до нескольких строк.'
      }finally{bitmap.close()}
    }
  }catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:'Не удалось открыть фото'}
  finally{fitting.value=false}
}
async function fit(){
  controller.abort();controller=new AbortController()
  const {signal}=controller
  ai.value=undefined;sheet.value='';progress.value=0;error.value='';firstOnly.value=false;baseline.value=undefined
  try{
    const lines=selected.value.slice()
    if(lines.length>1){
      const first=await matchPhoto(lines.slice(0,1),signal,(p:number)=>{progress.value=Math.round(p*.25)})
      baseline.value=first.hands[0] as Hand
    }
    const result=await matchPhoto(lines,signal,(p:number)=>{progress.value=lines.length>1?25+Math.round(p*.75):p})
    hands.value=result.hands as Hand[]
  }catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:'Попробуйте другие строки'}
  finally{if(!signal.aborted)progress.value=-1}
}
</script>
<template>
  <section class="photo">
    <template v-if="!hands.length">
      <p>Выберите снимок нескольких ровных строк на светлой бумаге. Подбор работает на устройстве. Фотография не сохраняется.</p>
      <div class="inline" v-if="progress<0"><label class="pick">{{rows.length?'Добавить фото':'Выбрать фото'}}<input type="file" multiple :disabled="fitting" accept="image/png,image/jpeg,image/webp" @change="load"></label>
        <button v-if="rows.length" class="link-btn" :disabled="fitting" @click="rows=[];error=''">Очистить образцы</button>
      </div>
      <template v-if="rows.length">
        <p>Отметьте до шести строк одного человека, можно с разных фотографий. Если вписать текст под образцом, движок точнее подберёт отдельные буквы.</p>
        <fieldset :disabled="progress>=0">
          <div v-for="(row,i) in rows" :key="i">
            <label><input type="checkbox" v-model="row.checked" :aria-label="'Строка '+(i+1)" :disabled="!row.checked&&selected.length>=6"><img :src="row.src" alt=""></label>
            <input v-if="row.checked" v-model="row.text" maxlength="78" :aria-label="'Текст строки '+(i+1)" placeholder="Текст строки, если знаете">
          </div>
        </fieldset>
        <button class="primary" :disabled="!selected.length||progress>=0||fitting" @click="fit">{{progress<0?'Подобрать варианты':'Сравниваем · '+progress+'%'}}</button>
        <button v-if="progress>=0" class="quiet" @click="stop">Остановить</button>
      </template>
      <p v-if="error" role="alert">{{error}}</p>
    </template>
    <template v-else>
      <div v-if="baseline&&!waiting&&!sheet&&!preparing" class="inline">
        <button class="quiet" :aria-pressed="!firstOnly" @click="firstOnly=false">Все строки · {{selected.length}}</button>
        <button class="quiet" :aria-pressed="firstOnly" @click="firstOnly=true">Только первая строка</button>
      </div>
      <img v-for="(row,i) in (firstOnly?selected.slice(0,1):selected)" :key="i" :src="row.src" alt="Образец">
      <section v-if="!firstOnly" class="visual">
        <template v-if="ai">
          <b>ИИ выбрал вариант {{ai.candidate}}</b>
          <p>Сравните уточнённый вариант с исходными на одной фразе. Изменения применятся только после выбора.</p>
          <small v-if="ai.cost!=null">Расход сервера · ${{ai.cost.toFixed(6)}}</small>
        </template>
        <template v-else-if="sheet">
          <b>Что получит Gemini 2.5 Flash Lite через OpenRouter</b>
          <img class="sheet" :src="sheet" alt="Выбранные строки и три варианта студии">
          <p>Отправится только эта картинка. Уберите подписи и личные данные. Модель выберет вариант и предложит поправки к наклону, ширине, интервалам и соединениям.</p>
          <div v-if="waiting" role="status"><progress/> Сравниваем образцы…</div>
          <div class="inline">
            <button v-if="!waiting" class="primary" @click="compare(true)">Отправить образцы и сравнить</button>
            <button class="quiet" @click="stop();sheet='';error=''">{{waiting?'Остановить':'Отмена'}}</button>
          </div>
        </template>
        <template v-else>
          <b>Сравнение с ИИ · эксперимент</b>
          <p>Модель может уточнить параметры по форме букв. Сначала проверьте картинку для отправки.</p>
          <button class="quiet" :disabled="preparing" @click="compare(false)">{{preparing?'Готовим…':'Подготовить сравнение с ИИ'}}</button>
        </template>
        <p v-if="error" role="alert">{{error}}</p>
      </section>
      <input v-model="phrase" maxlength="150" aria-label="Проверить на своём тексте">
      <button class="result" v-for="({hand,svg},i) in results" :key="i" @click="emit('choose',hand)">
        <b>{{ai&&!firstOnly?(i===0?'ИИ':i):i+1}} · {{engine.families[hand.family!].name}}</b><span>Выбрать и настроить →</span>
        <div v-html="svg"></div>
      </button>
      <button class="quiet" @click="stop();hands=[];error=''">Изменить образцы</button>
    </template>
  </section>
</template>
<style scoped>
.photo{display:grid;gap:12px;justify-items:start;max-width:760px;margin:auto}
.inline [aria-pressed=true]{background:var(--tint);color:var(--accent);border-color:var(--accent)}
.visual{display:grid;gap:9px;width:100%;padding:14px;background:var(--bg);border-radius:12px}
.visual p{margin:0;font-size:.9rem}
.visual .sheet{max-height:none;height:auto}
.visual button{justify-self:start;white-space:normal}
.photo>*{min-width:0;max-width:100%}
.pick,.result{padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--surface);cursor:pointer}
.pick:focus-within,.result:hover{border-color:var(--accent);background:var(--tint)}
.pick input{position:absolute;opacity:0;width:1px}
fieldset{border:none;padding:0;width:100%;display:grid;gap:10px;max-height:38vh;overflow:auto}
fieldset label{display:flex;gap:10px;align-items:center;cursor:pointer}
img{width:100%;min-width:0;max-height:70px;object-fit:contain;background:white;border-radius:6px}
input:not([type]){width:100%;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text)}
.result{width:100%;text-align:left;color:var(--text)}
.result span{float:right;color:var(--accent);font-size:.85rem}
.result div{clear:both;background:white;margin-top:6px;border-radius:6px}
.result :deep(svg){display:block;width:100%;height:auto}
</style>
