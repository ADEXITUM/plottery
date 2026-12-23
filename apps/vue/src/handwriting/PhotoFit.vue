<script setup lang="ts">
import {computed,ref,onBeforeUnmount} from 'vue'
import {engine} from './engine'
import {inContext} from './fit'
import {photoLines,matchPhoto} from './photo.js'
import Icon from '../components/Icon.vue'
import {blankState,type Hand} from '../data/model'

const props=defineProps<{fixedText?:string}>()
const reference='Петя прочитал четыре строчки'
const emit=defineEmits<{choose:[hand:Hand]}>()
const demo=engine.render(reference,engine.withFamily(blankState().handwriting.hand,'round')).page.outerHTML
const rows=ref<{canvas:HTMLCanvasElement;src:string;checked:boolean;text:string}[]>([])
const fitting=ref(false),firstOnly=ref(false)
type Doubt={letter:string;choices:number[]}
const doubts=ref<Doubt[][]>([]),firstDoubts=ref<Doubt[]>([])
const baseline=ref<Hand>()
function word(c:string){
  const text=(firstOnly.value?selected.value.slice(0,1):selected.value).map(r=>r.text).join(' ')
  return inContext(text,c).split(/\s+/).find(w=>w.includes(c))??c
}
function form(hand:Hand,c:string,k:number){
  const {page}=engine.render(word(c),hand,{force:{[c]:k},interactive:true})
  for(const group of page.querySelectorAll<SVGGElement>('[data-letter]')){
    if(group.dataset.letter===c)group.setAttribute('stroke','#008475')
  }
  return page.outerHTML
}
const selected=computed(()=>rows.value.filter(r=>r.checked))
const progress=ref(-1),error=ref(''),hands=ref<Hand[]>([])
const phrase=ref('Утро в городе. Пишу пару строк, чтобы сравнить буквы и расстояния между словами.')
const results=computed(()=>(firstOnly.value&&baseline.value?[baseline.value]:hands.value).map(hand=>{
  const {page}=engine.render(props.fixedText||phrase.value.trim()||'Пример почерка',hand,{wrap:true,width:780} as Parameters<typeof engine.render>[2])
  return {hand,svg:page.outerHTML}
}))
let controller=new AbortController()
onBeforeUnmount(()=>controller.abort())
function stop(){controller.abort();progress.value=-1}
async function load(event:Event){
  const input=event.target as HTMLInputElement,files=Array.from(input.files??[])
  if(!files.length)return
  input.value=''
  controller.abort();controller=new AbortController()
  const {signal}=controller
  rows.value=[];hands.value=[];doubts.value=[];firstDoubts.value=[]
  baseline.value=undefined;firstOnly.value=false;progress.value=-1
  error.value='';fitting.value=true
  try{
    for(const file of files){
      if(props.fixedText&&!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Выберите фотографию PNG, JPEG или WebP.')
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
  finally{if(!signal.aborted)fitting.value=false}
}
async function fit(){
  controller.abort();controller=new AbortController()
  const {signal}=controller
  progress.value=0;error.value='';firstOnly.value=false;baseline.value=undefined
  try{
    const lines=selected.value.slice()
    if(lines.length>1){
      const first=await matchPhoto(lines.slice(0,1),signal,(p:number)=>{progress.value=Math.round(p*.25)})
      firstDoubts.value=first.doubts[0]
      baseline.value=first.hands[0] as Hand
    }
    const result=await matchPhoto(lines,signal,(p:number)=>{progress.value=lines.length>1?25+Math.round(p*.75):p})
    doubts.value=result.doubts
    hands.value=result.hands as Hand[]
  }catch(e){if(!signal.aborted)error.value=e instanceof Error?e.message:'Попробуйте другие строки'}
  finally{if(!signal.aborted)progress.value=-1}
}
</script>
<template>
  <section class="photo">
    <template v-if="!hands.length">
      <div v-if="!rows.length" class="shoot">
        <p>Напишите на светлом листе своим обычным почерком</p>
        <div class="frame" aria-hidden="true"><div v-html="demo"/></div>
        <strong>«{{reference}}»</strong>
        <p>Держите камеру прямо над листом. Снимите строку целиком, без теней. Подойдёт и фото из вашей тетради.</p>
      </div>
      <div class="inline" v-if="progress<0"><label class="pick"><Icon name="camera"/>{{rows.length?'Заменить фото':'Выбрать фото'}}<input type="file" multiple :disabled="fitting" accept="image/png,image/jpeg,image/webp" @change="load"></label>
        <button v-if="rows.length" class="link-btn" :disabled="fitting" @click="rows=[];error=''">Очистить образцы</button>
      </div>
      <small v-if="!rows.length">PNG, JPEG или WebP · Можно выбрать несколько сразу</small>
      <template v-if="rows.length">
        <p>Отметьте до шести строк одного человека, можно с разных фотографий. Точная подпись помогает подобрать отдельные буквы. <template v-if="fixedText">Если подходящей фразы нет, оставьте строку без подписи.</template></p>
        <fieldset :disabled="progress>=0">
          <div v-for="(row,i) in rows" :key="i">
            <label><input type="checkbox" v-model="row.checked" :aria-label="'Строка '+(i+1)" :disabled="!row.checked&&selected.length>=6"><img :src="row.src" alt=""></label>
            <select v-if="row.checked&&fixedText" v-model="row.text" :aria-label="'Подпись строки '+(i+1)">
              <option value="">Без подписи</option>
              <option v-for="line in [reference,...fixedText.split('\n')]" :key="line">{{line}}</option>
            </select>
            <input v-else-if="row.checked" v-model="row.text" maxlength="78" :aria-label="'Текст строки '+(i+1)" placeholder="Текст строки, если знаете">
          </div>
        </fieldset>
        <button class="primary" :disabled="!selected.length||progress>=0||fitting" @click="fit">{{progress<0?'Подобрать варианты':'Сравниваем · '+progress+'%'}}</button>
        <button v-if="progress>=0" class="quiet" @click="stop">Остановить</button>
      </template>
      <p v-if="error" role="alert">{{error}}</p>
    </template>
    <template v-else>
      <div v-if="baseline" class="inline">
        <button class="quiet" :aria-pressed="!firstOnly" @click="firstOnly=false">Все строки · {{selected.length}}</button>
        <button class="quiet" :aria-pressed="firstOnly" @click="firstOnly=true">Только первая строка</button>
      </div>
      <img v-for="(row,i) in (firstOnly?selected.slice(0,1):selected)" :key="i" :src="row.src" alt="Образец">
      <input v-if="!fixedText" v-model="phrase" maxlength="150" aria-label="Проверить на своём тексте">
      <template v-for="({hand,svg},i) in results" :key="(firstOnly?'first':'all')+i">
      <button class="result" @click="emit('choose',hand)">
        <b>{{i+1}} · {{engine.families[hand.family!].name}}</b><span>Выбрать и настроить →</span>
        <div v-html="svg"></div>
      </button>
      <details v-if="(firstOnly?firstDoubts:doubts[i])?.length" class="doubts">
        <summary>Уточнить похожие буквы · {{(firstOnly?firstDoubts:doubts[i]).map(d=>d.letter).join(', ')}}</summary>
        <p>Эти формы одинаково близки к образцу. Выберите привычное написание или пропустите. Изменится только вариант {{i+1}}.</p>
        <div v-for="{letter,choices} in firstOnly?firstDoubts:doubts[i]" :key="letter" class="pair">
          <b>{{letter}}</b>
          <button v-for="(k,n) in choices" :key="k" :aria-label="letter+' в слове '+word(letter)+', образец '+(n+1)"
            :aria-pressed="(hand.forms[letter]?.[0]??engine.baseForm(hand.family,letter))===k"
            @click="hand.forms[letter]=[k]" v-html="form(hand,letter,k)"></button>
        </div>
      </details>
      </template>
      <button class="quiet" @click="stop();hands=[];error=''">Изменить образцы</button>
    </template>
  </section>
</template>
<style scoped>
.doubts{width:100%;font-size:.88rem;margin-bottom:6px}
summary{color:var(--accent);cursor:pointer;font-weight:600}
.doubts p{color:var(--muted);margin:8px 0}
.pair{display:grid;grid-template-columns:24px repeat(2,minmax(0,1fr));align-items:center;gap:8px;margin:8px 0}
.pair button{background:white;border-radius:10px;border:2px solid var(--line);padding:5px}
.pair [aria-pressed=true]{border-color:var(--btn);box-shadow:0 0 0 2px var(--tint)}
.pair :deep(svg){display:block;width:100%;height:65px}
.photo{display:grid;grid-template-columns:minmax(0,1fr);gap:12px;justify-items:start;max-width:760px;margin:auto}
.inline [aria-pressed=true]{background:var(--tint);color:var(--accent);border-color:var(--accent)}
.photo>*{min-width:0;max-width:100%}
.pick,.result{padding:10px 14px;border:1px solid var(--line);border-radius:12px;background:var(--surface);cursor:pointer}
.pick{display:inline-flex;align-items:center;gap:9px;color:var(--accent);font-weight:700;background:var(--tint);padding:14px 18px}
.shoot{display:grid;gap:10px;font-size:.93rem;line-height:1.5;width:100%}
.shoot p:last-child,small{color:var(--muted)}
.frame{position:relative;display:grid;place-items:center;padding:20px 16px;border-radius:14px;background:var(--board);overflow:hidden;perspective:420px}
.frame div{width:100%;border-radius:5px;background:repeating-linear-gradient(white 0 19px,#d9e7ff 19px 20px);padding:9px;animation:aim 5s ease-in-out infinite}
.frame :deep(svg){display:block;width:100%;height:55px}
.frame:after{content:'';position:absolute;inset:12px 9px;border:2px solid var(--btn);border-radius:8px;clip-path:polygon(0 0,100% 0,100% 100%,0 100%,0 0,16px 0,16px 100%,calc(100% - 16px) 100%,calc(100% - 16px) 0,0 0);animation:snap 5s infinite}
@keyframes aim{0%,100%{transform:rotateX(26deg) rotateZ(-7deg) scale(.82)}35%,82%{transform:none}}
@keyframes snap{0%,26%,100%{opacity:0}42%,80%{opacity:1}}
@media(prefers-reduced-motion:reduce){.frame div,.frame:after{animation:none}}
.pick:focus-within,.result:hover{border-color:var(--accent);background:var(--tint)}
.pick input{position:absolute;opacity:0;width:1px}
fieldset{border:none;padding:0;width:100%;display:grid;gap:10px;max-height:38vh;overflow:auto}
fieldset select{width:100%;max-width:100%}
fieldset label{display:flex;gap:10px;align-items:center;cursor:pointer}
img{width:100%;min-width:0;max-height:70px;object-fit:contain;background:white;border-radius:6px}
input:not([type]){width:100%;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text)}
.result{width:100%;text-align:left;color:var(--text)}
.result span{float:right;color:var(--accent);font-size:.85rem}
.result div{clear:both;background:white;margin-top:6px;border-radius:6px}
.result :deep(svg){display:block;width:100%;height:auto}
</style>
