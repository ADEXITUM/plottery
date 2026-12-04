<script setup lang="ts">
import {computed,ref} from 'vue'

const props=defineProps<{side:'upper'|'lower';foldY:number;firstRuleX:number;byEdges?:boolean}>()
const step=ref(0),replay=ref(0)
const turning=computed(()=>props.side==='upper')
const nextSide=computed(()=>turning.value?'нижней':'верхней')
const headings=computed(()=>['Положите тетрадь верхом влево',props.byEdges?'Совместите два края':'Совместите первую полную клетку',
  turning.value?'Перелистните один лист':'Оставьте разворот открытым'])
const tip=computed(()=>[
  'Поверните раскрытую тетрадь так, чтобы верх обеих страниц смотрел влево. Сгиб идёт поперёк стола. Парковка ручки находится вверху справа.',
  props.byEdges?'Нижний срез обеих страниц положите вдоль правой линии сетки. Наружный край левой страницы подведите к нижнему краю корпуса.': 'Первую полную синюю линию совместите с X'+props.firstRuleX+' мм по всей её длине. Сгиб выставьте на Y'+props.foldY+' мм.',
  (turning.value?'Когда правая страница готова и ручка припаркована вверху справа, переведите один лист через сгиб и снова совместите метки.':'Когда левая страница готова и ручка припаркована вверху справа, оставьте бумагу на месте.')+
    ' Следующая страница будет на '+nextSide.value+' половине стола.'
][step.value])
</script>

<template>
  <section class="placement-guide" aria-label="Как уложить раскрытую тетрадь">
    <div class="illustration">
      <svg :key="step+'-'+replay+'-'+side" viewBox="0 0 320 278" role="img" :aria-label="headings[step]">
        <defs>
          <pattern id="guide-cells" width="8" height="8" patternUnits="userSpaceOnUse" x="80" y="32">
            <path d="M8 0H0V8" fill="none" stroke="#d8dbde" stroke-width=".6"/>
          </pattern>
        </defs>
        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
          <g v-if="step!==1">
            <rect x="59" y="20" width="191" height="236" rx="8" fill="#fafafa" stroke="#949a9e"/>
            <path d="M65 37h179M66 241h178" stroke="#b4babd" stroke-dasharray="2 4"/>
            <path d="M70 28v220m-4-11h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4m-4-16h4" stroke="#b4babd"/>
            <g :class="{'settle':step===0}">
              <path d="M78 33Q147 28 232 34V235Q159 230 78 235Z" fill="#fff" stroke="#666d72" stroke-width="1.3"/>
              <path d="M80 36Q147 31 229 36V232Q155 228 80 232Z" fill="url(#guide-cells)"/>
              <path d="M78 134Q153 130 232 134" stroke="#747b80" stroke-width="1.5"/>
              <path d="M80 47H230M80 219H230" stroke="#a0a6aa"/>
              <path v-if="step===2" :d="turning?'M79 135H231V233H79Z':'M79 34H231V133H79Z'" fill="#606971" fill-opacity=".11" stroke="#606971" :class="{'other-page':!turning}"/>
              <g v-if="step===2&&turning" class="leaf">
                <path d="M79 134V35Q153 29 231 35V134Z" fill="white" stroke="#727a80"/>
                <path d="M80 133V36Q154 30 230 36V133Z" fill="url(#guide-cells)"/>
                <path d="M81 48Q151 44 229 48" stroke="#a0a6aa"/>
                <path d="M215 35q10 3 16 14v-14Z" fill="#ebedef" stroke="#92999d"/>
              </g>
            </g>
            <g transform="translate(234 42)" data-guide-pen>
              <title>Парковка вверху справа</title>
              <rect x="-8" y="-14" width="16" height="13" rx="3" fill="#d4e7e4" stroke="#25635f"/>
              <path d="M-3-8h6v12l-3 5-3-5Z" fill="#fff" stroke="#25635f" stroke-width="1.5"/><circle cy="10" r="2" fill="#25635f"/>
            </g>
            <path v-if="step===0" d="M115 84H77m8-5-8 5 8 5" stroke="#40474c" stroke-width="1.8"/>
          </g>
          <g v-else-if="byEdges">
            <rect x="57" y="24" width="195" height="228" rx="6" fill="#e8edec" stroke="#949a9e"/>
            <rect x="72" y="32" width="161" height="212" fill="#f9fbfa" stroke="#899b9a"/>
            <g class="align-rule"><rect x="79" y="21" width="154" height="231" fill="url(#guide-cells)" stroke="#6e8180"/><path d="M79 136h154" stroke="#6e8180"/>
              <path d="M233 32v220H79" stroke="#167b72" stroke-width="2.8"/></g>
            <path d="M260 93h-21l6-5m-6 5 6 5M139 270v-12l-5 5m5-5 5 5" stroke="#167b72" stroke-width="2"/>
          </g>
          <g v-else>
            <rect x="42" y="46" width="236" height="178" rx="6" fill="#fafafa" stroke="#bbc0c3"/>
            <path d="M102 58V214" stroke="#5a6268" stroke-dasharray="3 3"/>
            <g class="align-rule">
              <path d="M94 78H263V195H94Z" fill="white" stroke="#a5aaae"/>
              <path d="M102 78V195m24-117v117m24-117v117m24-117v117m24-117v117m24-117v117m24-117v117M94 94H263M94 118H263M94 142H263M94 166H263M94 190H263" stroke="#c1c6c9"/>
              <path d="M102 78V195" stroke="#525a60" stroke-width="1.8"/>
            </g>
            <path d="M88 64h28m-14-5v10M88 208h28m-14-5v10" stroke="#4d555b"/>
          </g>
        </g>
      </svg>
    </div>
    <div class="instructions">
      <p class="meta">Укладка тетради · шаг {{step+1}} из 3</p>
      <h3>{{headings[step]}}</h3>
      <p aria-live="polite">{{tip}}</p>
      <div class="buttons">
        <button v-if="step>0" class="quiet" @click="step--">Назад</button>
        <button v-if="step<2" class="primary" @click="step++">Дальше</button>
        <button class="link-btn" @click="replay++">Повторить анимацию</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.placement-guide{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:clamp(14px,3vw,28px);align-items:center}
.illustration{background:white;border:1px solid #dce0e2;border-radius:12px}
svg{display:block;width:100%;height:auto}
.instructions h3{margin:.35rem 0;font-size:1.2rem}
.instructions p{line-height:1.5}
.buttons{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.settle{animation:settle 2.8s ease-in-out both}
.align-rule{animation:align-rule 2.8s ease-in-out both}
.leaf{transform-origin:0 134px;animation:turn-leaf 3.2s ease-in-out both}
.other-page{animation:show-page 2.2s ease-in-out both}
@keyframes settle{0%,15%{transform:translate(12px,9px) rotate(3deg)}80%,100%{transform:none}}
@keyframes align-rule{0%,15%{transform:translateX(16px)}80%,100%{transform:none}}
@keyframes turn-leaf{0%,12%{transform:scaleY(1)}50%{transform:scaleY(.05) skewX(-3deg)}88%,100%{transform:scaleY(-1)}}
@keyframes show-page{0%,15%{opacity:0}85%,100%{opacity:1}}
@media(max-width:640px){.placement-guide{grid-template-columns:1fr}.illustration svg{max-height:32vh}}
@media(prefers-reduced-motion:reduce){.settle,.align-rule,.leaf,.other-page{animation:none}.leaf{transform:scaleY(-1)}.buttons .link-btn{display:none}}
</style>
