<script setup lang="ts">
import {computed,ref,onBeforeUnmount} from 'vue'
import {engine} from './engine'
import {photoLines,matchPhoto} from './photo.js'
import type {Hand} from '../data/model'

const emit=defineEmits<{choose:[hand:Hand]}>()
const rows=ref<{canvas:HTMLCanvasElement;src:string;checked:boolean;text:string}[]>([])
const selected=computed(()=>rows.value.filter(r=>r.checked))
const progress=ref(-1),error=ref(''),hands=ref<Hand[]>([])
const phrase=ref('Утро в городе. Пишу пару строк, чтобы сравнить буквы и расстояния между словами.')
const results=computed(()=>hands.value.map(hand=>{
  const {page}=engine.render(phrase.value.trim()||'Пример почерка',hand,{wrap:true,width:780} as Parameters<typeof engine.render>[2])
  return {hand,svg:page.outerHTML}
}))
let controller=new AbortController()
onBeforeUnmount(()=>controller.abort())
async function load(event:Event){
  const input=event.target as HTMLInputElement,file=input.files?.[0]
  if(!file)return
  input.value=''
  controller.abort();controller=new AbortController()
  const {signal}=controller
  rows.value=[];hands.value=[];error.value='';progress.value=-1
  try{
    const bitmap=await createImageBitmap(file)
    try{
      if(signal.aborted)return
      rows.value=photoLines(bitmap).map((canvas,i)=>({canvas,checked:i<3,text:'',src:canvas.toDataURL()}))
      if(!rows.value.length)error.value='Не удалось отделить строки. Обрежьте снимок до нескольких строк.'
    }finally{bitmap.close()}
  }catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:'Не удалось открыть фото'}
}
async function fit(){
  controller.abort();controller=new AbortController()
  const {signal}=controller
  progress.value=0;error.value=''
  try{
    const result=await matchPhoto(selected.value,signal,(p:number)=>{progress.value=p})
    hands.value=result.hands as Hand[]
  }catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:'Попробуйте другие строки'}
  finally{if(!signal.aborted)progress.value=-1}
}
</script>
<template>
  <section class="photo">
    <template v-if="!hands.length">
      <p>Выберите снимок нескольких ровных строк на светлой бумаге. Подбор работает на устройстве. Фотография не сохраняется.</p>
      <label class="pick">{{rows.length?'Сменить фото':'Выбрать фото'}}<input type="file" accept="image/png,image/jpeg,image/webp" @change="load"></label>
      <template v-if="rows.length">
        <p>Отметьте до трёх строк. Если вписать текст под образцом, движок точнее подберёт отдельные буквы.</p>
        <fieldset :disabled="progress>=0">
          <div v-for="(row,i) in rows" :key="i">
            <label><input type="checkbox" v-model="row.checked" :aria-label="'Строка '+(i+1)" :disabled="!row.checked&&selected.length>=3"><img :src="row.src" alt=""></label>
            <input v-if="row.checked" v-model="row.text" maxlength="78" :aria-label="'Текст строки '+(i+1)" placeholder="Текст строки, если знаете">
          </div>
        </fieldset>
        <button class="primary" :disabled="!selected.length||progress>=0" @click="fit">{{progress<0?'Подобрать варианты':'Сравниваем · '+progress+'%'}}</button>
      </template>
      <p v-if="error" role="alert">{{error}}</p>
    </template>
    <template v-else>
      <img v-for="row in selected" :key="row.src" :src="row.src" alt="Образец">
      <input v-model="phrase" maxlength="150" aria-label="Проверить на своём тексте">
      <button class="result" v-for="({hand,svg},i) in results" :key="i" @click="emit('choose',hand)">
        <b>{{i+1}} · {{engine.families[hand.family!].name}}</b><span>Выбрать и настроить →</span>
        <div v-html="svg"></div>
      </button>
      <button class="quiet" @click="hands=[]">Изменить образцы</button>
    </template>
  </section>
</template>
<style scoped>
.photo{display:grid;gap:12px;justify-items:start;max-width:760px;margin:auto}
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
