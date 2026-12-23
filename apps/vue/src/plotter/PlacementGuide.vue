<script setup lang="ts">
import {computed,onMounted,ref} from 'vue'
import type {BedPlacement,LetterDocument} from '../data/model'
import {type PageSide,pageGrid,redMargin,rulingStep} from '../data/notebook-paper'
import {bed,upperRightPark,type Rect} from './bed'
import {housingBottomY} from './notebook-layout'

const props=defineProps<{
  sample?:boolean;page:LetterDocument;placement:BedPlacement;active:Rect;other?:Rect;side?:PageSide
  heading:string;steps:string[]
}>()
const emit=defineEmits<{close:[]}>()
const dialog=ref<HTMLDialogElement>(),replay=ref(0)
onMounted(()=>dialog.value?.showModal())
const cols=bed.w/bed.grid,rows=bed.h/bed.grid
const turn=computed(()=>!props.placement.rotated?0:props.placement.turn==='left'?-90:90)
const title=computed(()=>props.side?'Как уложить тетрадь':props.sample?'Как уложить лист':'Как уложить лист '+props.page.format.toUpperCase())
const label=computed(()=>props.side?(props.side==='left'?'Левая':'Правая')+' страница':props.sample?'Лист':props.page.format.toUpperCase())
const upright=computed(()=>props.page.notebookLayout==='upright')
const pages=computed(()=>{
  const result=[{rect:props.active,side:props.side,active:true}]
  if(props.other)result.push({rect:props.other,side:props.side==='left'?'right':'left',active:false})
  return result
})
const area=computed(()=>{
  const rects=pages.value.map(p=>p.rect)
  const left=Math.min(...rects.map(r=>r.x)),top=Math.min(...rects.map(r=>r.y))
  const right=Math.max(...rects.map(r=>r.x+r.w)),bottom=Math.max(...rects.map(r=>r.y+r.h))
  // The raised sheet turns about its centre, preserving page and fold positions.
  const cx=(left+right)/2,cy=(top+bottom)/2
  const x=Math.min(-65,left-20),y=Math.min(-44,top-26)
  const w=Math.max(bed.w+65,right+20)-x,h=Math.max(bed.h+41,bottom+26)-y
  return {left,right,top,bottom,view:[x,y,w,h].join(' '),ratio:w/h,
    origin:(cx-x)/w*100+'% '+(cy-y)/h*100+'%'}
})
const pitch=computed(()=>rulingStep(props.page))
const cell=computed(()=>pageGrid(props.page)?.width??pitch.value)
const sideName=(side?:PageSide)=>side==='left'?'Левая':side==='right'?'Правая':props.sample?'Лист':props.page.format.toUpperCase()
function margin(side:PageSide,r:Rect){
  const width=redMargin(props.page,side)
  if(!width)return
  const start=(side==='left')===(turn.value!==-90)
  if(turn.value){
    const y=r.y+(start?width:r.h-width)
    return {x1:r.x,x2:r.x+r.w,y1:y,y2:y}
  }
  const x=r.x+(start?width:r.w-width)
  return {x1:x,x2:x,y1:r.y,y2:r.y+r.h}
}
</script>

<template>
  <dialog ref="dialog" class="placement-guide" aria-labelledby="placement-title" @cancel.stop.prevent="emit('close')">
    <header>
      <h2 id="placement-title">{{title}}</h2>
      <button class="dismiss" aria-label="Закрыть подсказку по укладке" @click="emit('close')">×</button>
    </header>
    <div class="scene" role="img" :aria-label="label+'. Сетка стола '+cols+' на '+rows+' сантиметров. '+heading+'. '+steps.join(' ')">
      <div :key="replay" class="camera" :style="{aspectRatio:area.ratio,'--ratio':area.ratio}">
        <svg class="machine" :viewBox="area.view" aria-hidden="true">
          <defs>
            <linearGradient id="frame-metal" x2="0" y2="1">
              <stop stop-color="#77909f"/><stop offset=".4" stop-color="#b4c3cb"/><stop offset="1" stop-color="#536979"/>
            </linearGradient>
          </defs>
          <g v-if="upright&&other">
            <rect :x="other.x" :y="other.y" :width="other.w" :height="other.h+12" rx="4" fill="#94a4b0"/>
            <text :x="other.x+other.w/2" :y="other.y+other.h+10" text-anchor="middle" font-size="10" fill="#132e40">Опора</text>
          </g>
          <rect x="-16" y="-18" :width="bed.w+32" :height="housingBottomY+25" rx="6" fill="#344859"/>
          <rect x="-16" y="-18" :width="bed.w+32" :height="housingBottomY+18" rx="6" fill="#c4cfd5" stroke="#8798a6"/>
          <rect :width="bed.w" :height="bed.h" fill="#f2f6f7"/>
          <g stroke="#a0adb7" stroke-width=".55" data-guide-grid>
            <path v-for="i in cols+1" :key="'x'+i" :d="'M'+(i-1)*bed.grid+' 0v'+bed.h"/>
            <path v-for="i in rows+1" :key="'y'+i" :d="'M0 '+(i-1)*bed.grid+'h'+bed.w"/>
          </g>
          <g font-size="7" fill="#5c7180" text-anchor="middle" data-guide-ruler>
            <text v-for="i in rows" :key="i" :x="bed.w+8" :y="i*bed.grid-2">{{i}}</text>
          </g>
          <rect x="-24" y="-24" width="15" :height="bed.h+34" rx="4" fill="#495e6d"/>
          <rect x="-20" y="-21" width="6" :height="bed.h+26" rx="3" fill="#96acb7"/>
          <rect x="-27" y="-26" width="22" height="29" rx="3" fill="#293f51"/>
          <rect x="-14" y="-23" :width="bed.w+34" height="16" rx="2" fill="url(#frame-metal)" stroke="#485e6d"/>
          <rect x="-14" :y="bed.h+10" :width="bed.w+34" height="12" rx="2" fill="url(#frame-metal)" stroke="#485e6d"/>
          <circle cx="-16" cy="-13" r="3.5" fill="#95efcd"/>
        </svg>
        <svg class="paper" :style="{transformOrigin:area.origin,'--turn':-turn+'deg'}" :viewBox="area.view" aria-hidden="true">
          <defs>
            <pattern id="guide-rule" :width="turn?pitch:cell" :height="turn?cell:pitch" patternUnits="userSpaceOnUse">
              <circle v-if="page.ruling==='dots'" cx="1" cy="1" r=".42" fill="#7999bc"/>
              <path v-else :d="page.ruling==='grid'?'M'+cell+' 0H0V'+pitch:turn?'M0 0V'+cell:'M0 0H'+cell" stroke="#9cb3ce" stroke-width=".5" fill="none"/>
            </pattern>
          </defs>
          <g v-for="{rect:r,side:s,active:selected} in pages" :key="s??'sheet'" :data-guide-side="s??'sheet'" :data-active="selected">
            <rect :x="r.x" :y="r.y" :width="r.w" :height="r.h" :fill="selected?'#fffefa':'#e9edf0'" stroke="#889aaa" rx="1.5"/>
            <rect v-if="page.ruling!=='plain'" :x="r.x" :y="r.y" :width="r.w" :height="r.h" fill="url(#guide-rule)"/>
            <line v-if="s" v-bind="margin(s,r)" stroke="#de7786" stroke-width=".85"/>
            <rect v-if="selected" :x="r.x" :y="r.y" :width="r.w" :height="r.h" fill="none" stroke="#157c71" stroke-width="2.4" rx="1.5"/>
            <g :transform="'translate('+(r.x+r.w/2)+' '+(r.y+r.h/2)+')'" text-anchor="middle">
              <g class="page-badge">
                <rect x="-35" y="-11" width="70" height="22" rx="11" :fill="selected?'#126e63':'#d1dce5'"/>
                <text y="4" font-size="12" font-weight="650" :fill="selected?'white':'#455869'">{{sideName(s)}}</text>
              </g>
            </g>
          </g>
          <path v-if="other" :d="upright?'M'+Math.max(active.x,other.x)+' '+area.top+'V'+area.bottom:'M'+area.left+' '+Math.max(active.y,other.y)+'H'+area.right"
            stroke="#687d92" stroke-dasharray="4 2" stroke-width="1.5"/>
          <g :transform="'translate('+(active.x+active.w/2)+' '+(active.y+active.h/2)+') rotate('+turn+') translate(0 '+(11-(turn?active.w:active.h)/2)+')'">
            <path d="M-4 1 0-5 4 1" stroke="#126e63" stroke-width="1.6" fill="none"/>
            <text fill="#126e63" y="11" text-anchor="middle" font-size="9" font-weight="700">ВЕРХ</text>
          </g>
        </svg>
        <svg class="gantry" :viewBox="area.view" aria-hidden="true">
          <g :transform="'translate('+upperRightPark.x+' 0)'">
            <g class="frame">
              <rect data-guide-rail x="-21" y="-19" width="14" :height="bed.h+38" rx="3" fill="#344859"/>
              <path :d="'M-17 -15V'+(bed.h+15)+'M-11 -15V'+(bed.h+15)" stroke="#aabecb" stroke-width="2"/>
              <rect v-for="y in [-24,bed.h+9]" :key="y" x="-26" :y="y" width="24" height="14" rx="3" fill="#243644"/>
              <g :transform="'translate(0 '+upperRightPark.y+')'">
                <rect x="-25" y="-10" width="29" height="20" rx="4" fill="#42596c" stroke="#243644"/>
                <circle r="6" fill="#d9e5eb" stroke="#203547" stroke-width="2"/>
                <circle r="2" fill="#203547"/>
              </g>
            </g>
          </g>
          <path d="M48 -31H162m-6 -5 6 5-6 5M54 -36l-6 5 6 5" stroke="#29495d" stroke-width="2" fill="none"/>
        </svg>
      </div>
    </div>
    <div class="legend"><span>{{label}} · на сетке</span><span>Сетка {{cols}} × {{rows}} см</span></div>
    <p class="axis">Рама движется влево и вправо по оси X. Держатель ручки ходит вдоль рамы.</p>
    <h3>{{heading}}</h3>
    <ol><li v-for="step in steps" :key="step">{{step}}</li></ol>
    <footer>
      <button class="quiet" @click="replay++">↻ Повторить анимацию</button>
      <button class="primary" @click="emit('close')">Понятно</button>
    </footer>
  </dialog>
</template>

<style scoped>
.placement-guide{width:min(510px,calc(100% - 20px));max-height:94dvh;margin:auto;padding:16px 20px;border-radius:18px;background:var(--surface);color:var(--text);border:1px solid var(--line);overflow:auto;overscroll-behavior:contain}
.placement-guide::backdrop{background:#07132899}
header,footer,.legend{display:flex;align-items:center;justify-content:space-between;gap:8px}
h2{font-size:1.12rem}
.scene{position:relative;display:grid;place-items:center;margin-top:10px;background:radial-gradient(ellipse at center,#fafcfe,#dae4ed);height:clamp(215px,45dvh,417px);border-radius:12px;overflow:hidden;perspective:1100px;container-type:size}
.camera{position:relative;width:min(100cqw,calc(100cqh * var(--ratio)));transform-style:preserve-3d;transform:rotateX(13deg);animation:angle 5s ease both}
.camera svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
:global([data-theme=tide] .placement-guide .scene){background:radial-gradient(ellipse at center,#274762,#0c182b)}
:global([data-theme=tide] .placement-guide .legend span:first-child::before){background:var(--accent)}
.machine{filter:drop-shadow(3px 6px 5px #22344444)}
.gantry{transform:translateZ(9px);pointer-events:none;filter:drop-shadow(2px 3px 2px #12325240)}
.frame{animation:travel 2.6s ease-in-out 4.3s}
@keyframes travel{50%{transform:translateX(-158px)}}
.axis{font-size:.85rem;margin:6px 0}
.paper{animation:place 5s ease both;transform:translateZ(3px);filter:drop-shadow(1px 2px 1px #12325240)}
.legend{margin-top:6px;font-size:.79rem;color:var(--muted);flex-wrap:wrap}
.legend span:first-child{display:flex;align-items:center;gap:6px}
.legend span:first-child::before{content:'';width:10px;height:10px;border-radius:3px;background:#16887a}
h3{font-size:1rem;margin:14px 0 5px}
ol{margin:0;padding-left:21px;font-size:.92rem;line-height:1.45}
li+li{margin-top:4px}
li::marker{color:var(--accent);font-weight:700}
footer{margin-top:15px;flex-wrap:wrap}
footer button{font-size:.86rem}
.page-badge{animation:caption 5s ease both}
@keyframes caption{
  0%,37%{transform:rotate(calc(-1 * var(--turn)))}
  65%,100%{transform:rotate(0deg)}
}
@keyframes angle{
  0%,51%{transform:rotateX(34deg) rotateZ(-9deg)}
  100%{transform:rotateX(13deg) rotateZ(0deg)}
}
@keyframes place{
  0%,14%{opacity:0;transform:translate3d(13%,5%,110px) rotateX(-13deg) rotateZ(var(--turn));filter:drop-shadow(6px 16px 8px #22344d55)}
  29%,37%{opacity:1;transform:translate3d(0,6%,81px) rotateX(-10deg) rotateZ(var(--turn)) scale(var(--lift-scale,1))}
  65%{transform:translate3d(0,2%,45px) rotateX(-7deg) rotateZ(0deg);filter:drop-shadow(4px 9px 6px #22344d50)}
  85%,100%{opacity:1;transform:translate3d(0,0,3px) rotateX(0deg) rotateZ(0deg);filter:drop-shadow(1px 2px 1px #12325240)}
}
@media(prefers-reduced-motion:reduce){.camera,.paper,.page-badge,.frame{animation:none}}
@media(max-width:460px){.paper{--lift-scale:.83}.placement-guide{padding:12px}.legend{font-size:.74rem}footer button{font-size:.8rem;padding:6px 9px}}
</style>
