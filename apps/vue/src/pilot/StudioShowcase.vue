<script setup lang="ts">
import {ref,onMounted,onUnmounted,computed,defineAsyncComponent} from 'vue'
import Icon from '../components/Icon.vue'
import {blankState} from '../data/model'
import {engine} from '../handwriting/engine'
const ContourTrial=defineAsyncComponent(()=>import('../sample/ContourTrial.vue'))
const trial=ref<{open:()=>void}>(),loadTrial=ref(false)
function photo(){
  if(trial.value)trial.value.open()
  else loadTrial.value=true
}
const tools=[
  ['mic','Речь в текст','Загрузите запись лекции или включите микрофон. Проверьте расшифровку и вставьте нужные строки в тетрадь.','Запись лекции'],
  ['pages','PDF, Word и сканы','Выберите абзацы и иллюстрации из документа. На скане можно выделить область и распознать текст.','Фрагмент PDF'],
  ['spark','Конспекты с ИИ','Задайте тему и число страниц. Студия подготовит запрос для ИИ-чата и оформит его ответ с заголовками, таблицами и схемами.','Сократи лекцию'],
  ['image','Фото в рисунок','Выделите контуры на фотографии, настройте детализацию и вставьте рисунок между строк. Плоттер повторит линии ручкой.','Контур рисунка'],
  ['table','Печать и экспорт сканов','Проверьте переносы, поля и время печати на листе или развороте тетради. Без плоттера сохраните страницы с эффектом скана в PNG или PDF.','Скан бумаги'],
] as const
const current=ref(0),theatre=ref<HTMLElement>(),shown=ref(false)
let observer:IntersectionObserver|undefined
onMounted(()=>{
  observer=new IntersectionObserver(([entry])=>{
    if(entry.isIntersecting){shown.value=true;observer?.disconnect()}
  },{threshold:.38})
  observer.observe(theatre.value!)
})
onUnmounted(()=>observer?.disconnect())
const examples=[
  ['Запись лекции','Сегодня поговорим','о круговороте воды.','Солнце нагревает воду.','Вода испаряется,','а затем остывает.','Из капель образуются','облака.'],
  ['Горные озёра','Высоко в горах вода','отражает небо и скалы.','Утром поверхность','озера особенно тихая.'],
  ['Краткий конспект','Три состояния воды','1. Лёд — твёрдое.','2. Вода — жидкое.','3. Пар — газообразное.','При нагревании лёд','тает, а вода кипит.'],
  ['Полевые заметки','Перевал на рассвете.','Вид с южного берега.','За хребтом показалось','солнце.'],
  ['Дневник похода','Вышли рано утром.','К полудню добрались','до горного озера.','Вода была прозрачной,','на дне блестели камни.','На берегу разбили','лагерь.']
]
const base=blankState().handwriting.hand
const lines=computed(()=>examples[current.value].map(x=>engine.render(x,base).page.outerHTML))
const ridges='M6 113 50 76 66 82 117 24 157 72 181 46 240 112 M15 107 29 104 51 82 55 91 89 68 117 24 109 49 121 46 131 74 153 90 159 71 181 46 176 69 185 66 197 87 212 93 M83 99 99 72 106 61 112 70 108 86 M43 110 65 101 66 84 M133 51 142 73 149 81 M158 99 180 77 173 90 M13 115 Q74 110 114 114 T238 114 M44 121H192 M67 128H157 M83 133H128 M138 42A23 23 0 1 1 185 41 M63 37q7 -3 11 3 3 -5 9 -6M43 51q7 -3 11 3 3 -5 9 -6'
</script>
<template>
  <section class="showcase wrap" id="studio">
    <div class="intro">
      <div class="eyebrow"><Icon name="spark"/>Возможности Студии</div>
      <h2>Из лекции в тетрадь</h2>
      <div class="tools">
        <div v-for="([icon,label,detail],i) in tools" :key="label" :class="{chosen:i===current}">
          <button :aria-expanded="i===current" :aria-controls="'tool-'+i" @click="current=i">
            <Icon :name="icon"/>{{label}} <Icon name="next"/>
          </button>
          <div class="fold" :id="'tool-'+i" :inert="i!==current">
            <div><p>{{detail}}</p>
              <button v-if="i===3" class="try-image" @click="photo">Попробовать на своём фото <Icon name="arrow"/></button>
            </div>
          </div>
        </div>
      </div>
    </div>
    <ContourTrial v-if="loadTrial" ref="trial" landing @vue:mounted="trial?.open()"/>
    <div ref="theatre" :class="{shown}" class="theatre" :data-scene="current" role="img" :aria-label="tools[current][3]+' и пример рукописной страницы'">
      <div class="halo"/><div class="halo inner"/>
      <div class="leaf" :key="'page'+current">
        <div class="writing heading" v-html="lines[0]"/>
        <div class="writing" v-html="lines[1]"/>
        <div class="writing" v-html="lines[2]"/>
        <svg v-if="current===1||current===3" class="lake" viewBox="0 0 248 148">
          <g v-if="current===3" class="landscape">
            <rect width="248" height="148" fill="#a4d7ee"/><circle cx="161" cy="40" r="23" fill="#ffe7bc"/>
            <path d="M0 115 50 76 66 82 117 24 157 72 181 46 248 115" fill="#43759e"/>
            <path d="M117 24 109 49 121 46 131 74 153 90 157 72 181 46 176 69 185 66 197 87 212 93 248 115H0L50 76 66 82" fill="#224775"/>
            <path d="M117 24 91 59 109 49 121 46 139 52 M181 46 167 65 176 61 195 60" fill="white"/>
            <rect y="114" width="248" height="34" fill="#52baba"/>
          </g>
          <path class="ridge" :d="ridges" fill="none" stroke="#254da0" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.45" pathLength="1"/>
        </svg>
        <div v-for="(line,i) in lines.slice(3)" :key="i" class="writing" :style="{animationDelay:(1.4+i*.42)+'s'}" v-html="line"/>
        <svg v-if="current===4" class="grain" width="100%" height="100%" aria-hidden="true">
          <filter id="noise"><feTurbulence type="fractalNoise" baseFrequency=".82" numOctaves="3" stitchTiles="stitch"/></filter>
          <rect width="100%" height="100%" filter="url(#noise)"/>
        </svg>
        <i v-if="current===4" class="scanner"/>
      </div>
      <div class="source" :key="current">
        <strong><span v-if="current===2" class="ai"><Icon name="spark"/>AI</span><Icon v-else :name="tools[current][0]"/>{{tools[current][3]}}</strong>
        <div v-if="current===0" class="wave"><i v-for="j in 36" :key="j" :style="{height:16+Math.sin(j*.31)**2*75+'%',animationDelay:-j*.14+'s'}"/></div>
        <p v-else-if="current===1" class="excerpt">Ветер стихает к ночи. <mark>Высоко в горах вода отражает небо и скалы. Утром поверхность озера особенно тихая.</mark> Днём на воде появляется рябь.</p>
        <div v-else-if="current===2" class="processing"><span>Выделяю главное…</span><span>Конспект готов</span><i/></div>
        <svg v-else-if="current===3" viewBox="0 0 248 148"><path :d="ridges" fill="none" stroke="currentColor" stroke-width="2"/></svg>
        <p v-else>PNG　·　PDF</p>
      </div>
    </div>
  </section>
</template>
<style scoped>
.showcase{position:relative;display:grid;grid-template-columns: .9fr 1.2fr;align-items:center;gap:6%;padding:clamp(65px,7vw,120px) 0}
.eyebrow{display:flex;align-items:center;color:var(--accent);gap:10px;font-size:.83rem;font-weight:750;letter-spacing:.075em;text-transform:uppercase}
h2{display:block;font-size:clamp(2rem,3.15vw,3.2rem);line-height:1.15;letter-spacing:-.045em;margin:15px 0 18px;font-weight:715;text-wrap:balance}
.tools{margin-top:28px}
.tools>div{border-top:1px solid #bfdfff21}
.tools button{display:flex;align-items:center;text-align:left;gap:16px;padding:18px 0;width:100%;font-size:clamp(1rem,1.36vw,1.32rem);font-weight:670;color:#c0cfe7}
.tools button .icon:last-child{margin-left:auto;width:16px;transition:transform .35s}
.chosen button .icon:last-child{transform:rotate(90deg)}
.chosen button,.tools button:hover,a{color:var(--accent)}
.fold{display:grid;grid-template-rows:0fr;opacity:0;transition:grid-template-rows .46s ease,opacity .35s}
.fold>div{min-height:0;overflow:hidden}
.chosen .fold{grid-template-rows:1fr;opacity:1}
.fold p,.fold a{display:block;margin:0 10px 20px 40px;line-height:1.65;color:#bacbe4;font-size:1rem}
.fold a{color:var(--accent);font-weight:650;text-decoration:none}
.theatre{position:relative;isolation:isolate;aspect-ratio:1.12;container-type:inline-size;perspective:1100px;background:radial-gradient(ellipse,#397ad448,transparent 70%);pointer-events:none}
.theatre:not(.shown) *{animation-play-state:paused}
.theatre:before{content:'';position:absolute;inset:-12%;background:radial-gradient(#97d5ff48 1px,transparent 1px) 0 0/21px 21px;mask-image:radial-gradient(ellipse,#000 15%,transparent 72%)}
.halo{position:absolute;inset:4% 0;transform:rotate(-22deg) scaleY(.83);border-radius:50%;border:1px solid #95c9ff32;box-shadow:0 0 50px #549fff0b,inset 0 0 40px #4887e910}
.inner{inset:13% 8%;border-color:#7deae641}
.leaf{position:absolute;width:55%;left:30%;top:5%;height:87%;padding:5% 5% 3% 6%;border-radius:1cqw;background:linear-gradient(90deg,transparent 8%,#e7a7ac 8% calc(8% + 1px),transparent 8%),repeating-linear-gradient(0deg,#bad3f593 0 1px,transparent 1px 3.4cqw),repeating-linear-gradient(90deg,#bad3f593 0 1px,transparent 1px 3.4cqw),linear-gradient(125deg,#fff,#e2edff);box-shadow:0 1px 1px #94afd4,1px 4px #dbe6f9,2px 6px #9aacc9,4px 8px #bacde7,0 35px 65px #0007;transform:rotateY(-13deg) rotateX(6deg) rotateZ(9deg);animation:turn .7s cubic-bezier(.15,.79,.15,1)}
.writing{animation:write 1.2s both;height:7.75cqw;display:grid;place-items:center start}
.writing :deep(svg){height:7cqw;width:auto;max-width:100%}
.heading{height:11cqw}
.heading :deep(svg){height:10cqw}
.lake{width:90%;display:block;margin:1.2cqw auto}
.ridge{stroke-dasharray:1;animation:sketch 3.2s ease both}
[data-scene="3"] .ridge{animation-delay:1s}
.landscape{animation:peel 3s .65s ease both}
[data-scene="4"] .leaf{filter:grayscale(1) contrast(1.32) brightness(.93);transform:rotate(-3.5deg) skew(-1.3deg,1deg)}
.scanner{position:absolute;inset:0 0 auto;height:2px;background:#000;box-shadow:0 0 23px 6px white;animation:scan 2.4s both}
.source{position:absolute;top:54%;left:1%;width:39%;border:1px solid #b9dfff55;padding:3.1cqw;border-radius:3.3cqw;color:#dfefff;font-size:2.55cqw;box-shadow:0 3cqw 7cqw #03091761,inset 0 1px 1px #e3faff4d;background:linear-gradient(120deg,#243d60e6,#162637e6);backdrop-filter:blur(18px);animation:float-in .65s both}
.source strong{display:flex;gap:1.6cqw;align-items:center}
.source .icon{color:var(--accent);width:3.2cqw;height:3.2cqw}
.source p,.source>svg{display:block;margin:2cqw 0 0;line-height:1.55;color:var(--accent)}
mark{color:#c3fff6;background:#338b9f72}
.wave{display:flex;gap:.43cqw;align-items:center;height:8cqw;margin-top:2cqw}
.wave i{width:.48cqw;background:var(--accent);border-radius:10px;animation:pulse 1.3s ease-in-out 3 alternate}
.writing:nth-child(2){animation-delay:.55s}
.writing:nth-child(3){animation-delay:1s}
.writing:nth-child(5){animation-delay:1.7s}
.writing:nth-child(6){animation-delay:2.1s}
@keyframes write{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}
@keyframes pulse{from{transform:scaleY(.24);opacity:.54}}
@keyframes turn{from{opacity:.4;transform:translate3d(8%,5%,-80px) rotate(13deg)}}
@keyframes float-in{from{opacity:0;transform:translate(-8%,16%)}}
@keyframes sketch{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes peel{0%,15%{clip-path:inset(0)}100%{clip-path:inset(0 0 0 100%)}}
@keyframes scan{0%{top:1%}95%{opacity:1}100%{top:99%;opacity:0}}
@media(max-width:760px){.showcase{grid-template-columns:1fr;gap:10px;padding:36px 0}.theatre{width:min(100%,450px);margin:auto}.tools button{padding:14px 0}.tools{margin-top:16px}.fold p,.fold a{font-size:.92rem;margin-left:36px}}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}.landscape,.scanner{display:none}}
.tools .try-image{font-size:.95rem;width:fit-content;gap:8px;color:var(--accent);padding:0 0 20px 40px}
.tools .try-image .icon:last-child{transform:none;width:18px}
.tools .try-image:hover{color:white}
.source .excerpt{font-size:2.25cqw;color:#acbfd3;line-height:1.5}
.excerpt mark{background:#1b8f8baa;box-shadow:0 0 0 1px #83fff84a;box-decoration-break:clone}
[data-scene="1"] .source{top:30%;width:41%}
[data-scene="2"] strong{gap:1.2cqw;letter-spacing:-.04em}
.ai{display:flex;align-items:center;gap:.4cqw;border-radius:1.1cqw;background:var(--accent);color:#073232;font-weight:850;padding:.65cqw 1cqw;font-size:2.3cqw}
.source .ai .icon{color:inherit}
.processing{position:relative;margin-top:2cqw;color:var(--accent)}
.processing span:first-child{position:absolute;opacity:0;animation:think 2s forwards}
.processing span+span{animation:done 2s both}
.processing i{display:block;height:.6cqw;background:var(--accent);border-radius:1cqw;transform-origin:left;animation:process 2s both;margin-top:1.5cqw;box-shadow:0 0 1.4cqw #66ffdf55}
[data-scene="2"] .leaf{animation-delay:1.45s}
[data-scene="2"] .leaf .writing{animation-delay:2s!important}
@keyframes think{0%,92%{opacity:1}to{opacity:0}}
@keyframes done{0%,93%{opacity:0}to{opacity:1}}
@keyframes process{from{transform:scaleX(.04)}}
.grain{position:absolute;inset:0;mix-blend-mode:multiply;opacity:.41;filter:contrast(2)}
[data-scene="4"] .leaf{box-shadow:inset 1.6cqw .6cqw 3cqw #141f32a1,inset -.6cqw -.5cqw 1.2cqw #03091456,0 3cqw 7cqw #010611aa}
[data-scene="4"] .writing:nth-child(odd){transform:rotate(-1.7deg) skewX(3deg);filter:blur(.07cqw)}
[data-scene="4"] .writing:nth-child(even){transform:rotate(.9deg) skewX(-4deg)}
</style>
