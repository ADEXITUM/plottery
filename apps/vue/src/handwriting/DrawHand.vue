<script setup lang="ts">
import {computed,ref,shallowRef,onBeforeUnmount,nextTick} from 'vue'
import {engine,type RenderHand} from './engine'
import {drawingWidth} from './photo.js'
import {available} from '../editor/lecture-ai'
import type {Hand,Notebook} from '../data/model'

const props=defineProps<{current:RenderHand;added:number}>()
const zoom=ref(false),setup=ref(true)
const emit=defineEmits<{choose:[hand:Hand,letters:Notebook['letters']];busy:[value:boolean]}>()
const ru='абвгдеёжзийклмнопрстуфхцчшщъыьэюя',en='abcdefghijklmnopqrstuvwxyz'
const sets=[
  {name:'Русские · а–я',chars:ru,sample:'съешь же ещё этих мягких\nфранцузских булок, да выпей чаю.\nвьюга и дождь, щука, ёж и цапля.',phrase:'мама пишет письмо. шёл дождь, и ветер стих.'},
  {name:'Русские · А–Я',chars:ru.toUpperCase(),sample:'А Б В Г Д Е Ё Ж З И Й\nК Л М Н О П Р С Т У Ф\nХ Ц Ч Ш Щ Ъ Ы Ь Э Ю Я',phrase:'Анна, Вера, Мария. Солнце и Луна.'},
  {name:'Английские · a–z',chars:en,sample:'the quick brown fox\njumps over the lazy dog.\npack my box with five dozen liquor jugs.',phrase:'the river runs through the city.'},
  {name:'Английские · A–Z',chars:en.toUpperCase(),sample:'A B C D E F G H I\nJ K L M N O P Q R\nS T U V W X Y Z',phrase:'London, Paris, Rome and New York.'},
  {name:'Цифры',chars:'0123456789',sample:'0123456789\n37 45 82 10 96\n2026 3,14 16:30',phrase:'0123456789   25 42 83 17 96'}
]
const group=ref(0),charset=ref(ru),picture=ref(''),problem=ref(''),waiting=ref(false),loading=ref(false)
const canvas=shallowRef<HTMLCanvasElement>(),input=ref<HTMLInputElement>(),elapsed=ref(0)
const result=shallowRef<{hand:Hand;letters:Notebook['letters'];seen:string;cost?:number}>()
const check=ref<string[]>([]),phrase=ref(sets[0].phrase)
const valid=computed(()=>/^[а-яёА-ЯЁa-zA-Z0-9]{1,33}$/u.test(charset.value)&&new Set(charset.value).size===charset.value.length)
const keys=computed(()=>Object.keys(result.value?.letters??{}))
const skipped=computed(()=>[...charset.value].filter(c=>!keys.value.includes(c)).join(''))
const accepted=computed(()=>Object.fromEntries(Object.entries(result.value?.letters??{}).filter(([c])=>check.value.includes(c))))
const preview=computed(()=>{
  if(!result.value)return ''
  const personalForms={...props.current.personalForms,...window.PocherkStrokes.compile(accepted.value,check.value)}
  return engine.render(phrase.value||sets[group.value].phrase,{...result.value.hand,personalForms},
    {wrap:true,width:440} as Parameters<typeof engine.render>[2]).page.outerHTML
})
const glyphs=computed(()=>keys.value.map(c=>({c,svg:engine.render(c,{...result.value!.hand,roughness:0,rhythm:0,
  personalForms:window.PocherkStrokes.compile({[c]:result.value!.letters[c]})}).page.outerHTML})))
let previous:{group:number;chars:string;canvas:HTMLCanvasElement;picture:string;phrase:string}|undefined
function restore(){
  if(!previous)return
  group.value=previous.group;phrase.value=previous.phrase;canvas.value=previous.canvas
  picture.value=previous.picture;charset.value=previous.chars;setup.value=false
}
let request:AbortController|undefined
onBeforeUnmount(()=>request?.abort())
function changeSet(){
  charset.value=sets[group.value].chars
  phrase.value=sets[group.value].phrase
  problem.value=''
}
async function readFile(){
  const file=input.value?.files?.[0]
  if(!file||waiting.value)return
  input.value!.value=''
  loading.value=true;problem.value='';picture.value='';canvas.value=undefined
  try{
    const image=await createImageBitmap(file)
    try{
      if(image.width<100||image.height<30)throw Error('Снимок слишком маленький. Возьмите более крупный фрагмент.')
      const target=document.createElement('canvas')
      target.width=960;target.height=768
      const ctx=target.getContext('2d')!
      const k=Math.min(944/image.width,752/image.height)
      ctx.fillStyle='white';ctx.fillRect(0,0,960,768)
      ctx.drawImage(image,(960-image.width*k)/2,(768-image.height*k)/2,image.width*k,image.height*k)
      const pixels=ctx.getImageData(0,0,960,768)
      // Keep ink contrast. Low-bit grayscale also bounds noisy phone images.
      const data=pixels.data
      let low=255,high=0
      for(let i=0;i<data.length;i+=4){
        const v=Math.round((data[i]+2*data[i+1]+data[i+2])/4)
        low=Math.min(low,v);high=Math.max(high,v)
        data[i]=data[i+1]=data[i+2]=v
      }
      if(high-low<18)throw Error('На снимке мало контраста. Выберите тёмный текст на светлой бумаге.')
      for(const bits of [8,5,3]){
        const mask=255<<(8-bits)
        for(let i=0;i<data.length;i+=4)data[i]=data[i+1]=data[i+2]=data[i]&mask
        ctx.putImageData(pixels,0,0)
        const png=target.toDataURL()
        if(png.length<=1100000){canvas.value=target;picture.value=png;return}
      }
      throw Error('Обрежьте фото до нескольких строк и повторите.')
    }finally{image.close()}
  }catch(e){problem.value=e instanceof Error?e.message:'Не удалось открыть снимок.'}
  finally{loading.value=false}
}
async function draw(){
  if(waiting.value||!canvas.value||!picture.value||!valid.value)return
  const task=request=new AbortController()
  const start=Date.now()
  elapsed.value=0;waiting.value=true;problem.value=''
  emit('busy',true)
  const timer=setInterval(()=>elapsed.value=Math.floor((Date.now()-start)/1000),500)
  const timeout=setTimeout(()=>task.abort('timeout'),180000)
  try{
    if(!await available(task.signal))throw Error('Для этого режима нужны сеть и сервер Plottery. Локальный подбор работает без сети.')
    const response=await fetch('./api/lecture',{method:'POST',signal:task.signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'},body:JSON.stringify({task:'draw-hand',image:picture.value,chars:charset.value})})
    if(!response.ok)throw Error(response.status===429?'Сервер занят или исчерпан лимит запросов. Попробуйте позже.':
      response.status===422?'Ответ обрезан. Выберите меньше букв.':'Не удалось получить штрихи. Проверьте контраст фото или выберите меньше букв.')
    const {fit,cost}=await response.json()
    task.signal.throwIfAborted()
    const letters:Notebook['letters']={}
    for(const c of charset.value)if(fit?.letters?.[c])letters[c]=fit.letters[c]
    const chars=Object.keys(letters)
    const personalForms=window.PocherkStrokes.compile(letters,chars)
    if(!chars.length||Object.keys(personalForms).length!==chars.length)throw Error('Модель вернула некорректные штрихи.')
    const hand:Hand={slant:fit.slant,spacing:fit.spacing,joins:fit.joins,roughness:fit.roughness,seed:props.current.seed,
      size:props.current.size,forms:props.current.forms,locked:[],family:props.current.family??'round',width:100,rhythm:34,flourish:45}
    if(props.added){
      // Additional alphabets use the same page geometry as the first batch.
      const {personalForms:_,...existing}=props.current
      Object.assign(hand,existing)
    }else hand.width=drawingWidth(canvas.value,{...hand,personalForms},chars.join(''))
    check.value=chars
    result.value={hand,letters,seen:fit.seen,cost}
    previous={group:group.value,phrase:phrase.value,canvas:canvas.value,picture:picture.value,chars:charset.value}
    setup.value=false;zoom.value=false
    await nextTick()
    document.querySelector('.style-picker .picker-body')?.scrollTo({top:0})
  }catch(e){
    problem.value=task.signal.aborted?(task.signal.reason==='timeout'?'Истекло время ожидания.':'Остановлено. Образец остался в окне.'):
      e instanceof Error?e.message:'Ошибка генерации.'
  }finally{
    clearInterval(timer);clearTimeout(timeout);waiting.value=false;emit('busy',false)
  }
}
</script>
<template>
  <section class="draw">
    <template v-if="!result||setup">
      <header>
        <div class="summary"><h3>Создать буквы по фотографии</h3>
          <small v-if="added">В черновике · {{added}}</small>
        </div>
        <p>GPT-5.5 нарисует штрихи с нуля. Можно проверить каждую букву и поправить её вручную. Точность зависит от образца.</p>
      </header>
      <div class="split">
        <section class="setup">
          <label>Что нарисовать
            <select v-model="group" :disabled="waiting" @change="changeSet">
              <option v-for="(item,i) in sets" :key="item.name" :value="i">{{item.name}}</option>
            </select>
          </label>
          <details>
            <summary>Изменить набор · {{charset.length}} из 33</summary>
            <input v-model="charset" :disabled="waiting" aria-label="Символы для создания" maxlength="33" spellcheck="false">
            <p>Оставьте нужные буквы или цифры без пробелов и повторов. Для другого регистра можно сделать отдельный запрос.</p>
          </details>
          <p v-if="!valid" role="alert">Нужно от 1 до 33 разных букв или цифр.</p>
          <strong>Как подготовить образец</strong>
          <p>Достаточно 3–6 строк обычным почерком. Можно взять готовые записи или переписать пример. Лучше показать каждую нужную букву хотя бы раз.</p>
          <div class="sample">{{sets[group].sample}}</div>
          <p>Снимите сверху при хорошем свете. Обрежьте фото до этих строк, без подписей и личных данных.</p>
        </section>
        <section class="setup">
          <input type="file" ref="input" accept="image/jpeg,image/png,image/webp" hidden @change="readFile">
          <button v-if="!picture" class="upload" :disabled="waiting||loading" @click="input?.click()">
            <span aria-hidden="true">＋</span>{{loading?'Открываем…':'Выбрать фотографию'}}
            <small>PNG, JPEG или WebP</small>
          </button>
          <template v-else>
            <strong>Проверьте перед отправкой</strong>
            <img :src="picture" alt="Образец для отправки">
            <button v-if="!waiting" class="quiet" @click="input?.click()">Заменить фотографию</button>
          </template>
          <p>После нажатия кнопки через OpenRouter уйдут только показанная картинка и набор символов. Запрос оплачивает сервер. При отмене возможны расходы.</p>
          <template v-if="waiting">
            <progress aria-label="Модель рисует буквы"/>
            <p role="status">Модель рисует штрихи · {{elapsed}} с</p>
            <button class="quiet" @click="request?.abort()">Остановить</button>
          </template>
          <button v-else class="primary" :disabled="!valid||!picture||loading" @click="draw">Отправить и создать буквы</button>
          <button v-if="result&&!waiting" class="quiet" @click="restore">Вернуть результат без запроса</button>
          <p v-if="problem" role="alert">{{problem}}</p>
        </section>
      </div>
    </template>
    <template v-else>
      <div class="summary"><h3>Готово · {{keys.length}} из {{charset.length}}</h3>
        <small v-if="typeof result.cost==='number'">Расход сервера · ${{result.cost.toFixed(6)}}</small>
      </div>
      <button class="link-btn zoom" :aria-pressed="zoom" @click="zoom=!zoom">{{zoom?'Обычный размер':'Увеличить для сравнения'}}</button>
      <div class="split compare" :class="{zoomed:zoom}">
        <div><strong>Образец</strong><img :src="picture" alt="Загруженные строки"></div>
        <div><strong>Новый почерк</strong><div class="ink" v-html="preview"/>
          <input v-model="phrase" aria-label="Проверить новый почерк" maxlength="150">
        </div>
      </div>
      <p>Нажмите на букву, чтобы оставить её прежнее начертание. Пунктиром отмечены буквы, которые модель считает достроенными по аналогии.</p>
      <p v-if="skipped" role="alert">Пропущены некорректные или отсутствующие формы · {{skipped}}</p>
      <div class="glyphs" role="group" aria-label="Буквы для сохранения">
        <button v-for="glyph in glyphs" :key="glyph.c" :class="{inferred:!result.seen.includes(glyph.c)}"
          :aria-label="'Буква '+glyph.c+(result.seen.includes(glyph.c)?'':' по аналогии')" :aria-pressed="check.includes(glyph.c)"
          @click="check=check.includes(glyph.c)?check.filter(c=>c!==glyph.c):[...check,glyph.c]">
          <span>{{glyph.c}} <b>{{check.includes(glyph.c)?'✓':'–'}}</b></span>
          <div v-html="glyph.svg"/>
        </button>
      </div>
      <div class="summary">
        <button class="quiet" @click="setup=true">К фотографии</button>
        <button class="primary" :disabled="!check.length" @click="emit('choose',result.hand,accepted)">Настроить почерк · {{check.length}}</button>
      </div>
      <p>На следующем шаге можно уточнить интервалы и наклон. Чтобы дополнить почерк, вернитесь на шаг «Подбор» и выберите другой набор.</p>
    </template>
  </section>
</template>
<style scoped>
.draw,.setup{display:grid;gap:12px;grid-template-columns:minmax(0,1fr);align-content:start}
.draw{max-width:790px;margin:auto;font-size:.92rem;line-height:1.5}
.draw h3{font-size:1.08rem;margin:0 0 3px}
.draw p,.draw small{font-size:.86rem;color:var(--muted);margin:0}
.draw [role=alert]{color:var(--text);background:#dd832426;padding:10px;border-radius:9px}
.split{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px}
.setup{gap:9px}
.setup label{display:grid;gap:6px;font-weight:600}
.setup summary{cursor:pointer;color:var(--accent);font-weight:600;font-size:.85rem}
.setup details{margin-bottom:6px}
.draw select,.draw input:not([type=file]){width:100%;padding:9px;border-radius:9px;border:1px solid var(--line);background:var(--surface);color:var(--text)}
.sample{white-space:pre-wrap;background:var(--bg);border-radius:12px;padding:11px 14px;font-size:.96rem}
.draw button{white-space:normal}
.upload{display:grid;align-content:center;gap:5px;border:1px dashed var(--accent);border-radius:14px;min-height:185px;background:var(--tint);color:var(--accent);font-weight:600}
.upload span{font-size:1.8rem}
.draw img,.ink{width:100%;border-radius:10px;background:white;display:block;object-fit:contain}
.setup img{max-height:235px}
progress{width:100%;accent-color:var(--accent)}
.zoom{justify-self:start}
.compare.zoomed{grid-template-columns:minmax(0,1fr)}
.compare.zoomed img,.compare.zoomed .ink{height:auto;max-height:65dvh;overflow:auto}
.compare img,.ink{height:182px;margin:6px 0}
.ink{display:grid;align-items:center;overflow:auto}
.ink :deep(svg){width:100%;height:auto;display:block}
.summary{display:flex;align-items:center;gap:12px;justify-content:space-between;flex-wrap:wrap}
.glyphs{display:grid;grid-template-columns:repeat(auto-fill,minmax(59px,1fr));gap:6px}
.glyphs button{border-radius:8px;background:white;border:2px solid var(--line);opacity:.55;padding:2px}
.glyphs [aria-pressed=true]{opacity:1;border-color:var(--accent)}
.glyphs button.inferred{border-style:dashed}
.glyphs span{display:flex;justify-content:space-between;padding:0 5px;color:#2b4870;font-size:.76rem}
.glyphs :deep(svg){display:block;width:100%;height:55px;margin-top:-10px}
@media(max-width:640px){.split{grid-template-columns:minmax(0,1fr);gap:14px}.upload{min-height:95px}.summary button{flex:auto}}
</style>
