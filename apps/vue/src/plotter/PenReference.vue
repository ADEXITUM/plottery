<script setup lang="ts">
import {bed,upperRightPark as park,upperRightStop as stop} from './bed'
defineProps<{advanced:boolean}>()
const unit=30,scale=unit/bed.grid
const x=268-(bed.w-park.x)*scale,y=10+park.y*scale
</script>
<template>
  <figure class="pen-reference">
    <svg viewBox="0 0 285 149" role="img" aria-label="Метка на первом пунктире слева от цифр, между рядами 3 и 4. Верхняя серая полоса вне области письма.">
      <rect x="6" y="10" width="262" height="135" rx="2" fill="#1b2528"/>
      <rect x="6" y="10" width="262" :height="stop.y*scale" fill="#50595c"/>
      <g stroke="white" stroke-width="1.1" opacity=".78" stroke-dasharray="5 4">
        <path v-for="i in 8" :key="'v'+i" :d="'M'+(268-i*unit)+' 10v135'"/>
        <path v-for="i in 4" :key="'h'+i" :d="'M6 '+(10+i*unit)+'H268'"/>
      </g>
      <g fill="white" font-size="18" text-anchor="middle">
        <text v-for="i in 4" :key="i" x="253" :y="10+(i-.5)*unit+6">{{i}}</text>
      </g>
      <rect x="14" y="22" width="182" height="32" rx="5" fill="#50595c"/>
      <text x="22" y="42" fill="white" font-size="13">Вне области письма</text>
      <path :d="'M6 '+(10+stop.y*scale)+'H268'" stroke="#e7b47f" stroke-width="1.3"/>
      <rect x="14" y="85" width="155" height="29" rx="6" fill="#174940"/>
      <text x="25" y="104" fill="white" font-weight="600" font-size="13">Старт и возврат</text>
      <path :d="'M169 '+y+'H'+(x-10)" stroke="#7affce" stroke-width="2"/>
      <circle :cx="x" :cy="y" r="9" fill="none" stroke="#7affce" stroke-width="2"/>
      <circle :cx="x" :cy="y" r="3.5" fill="#7affce"/>
    </svg>
    <figcaption>Первый пунктир слева от цифр, на границе рядов 3 и 4.<template v-if="advanced"> X{{park.x}} Y{{park.y}}.</template></figcaption>
  </figure>
</template>
<style scoped>
.pen-reference{margin:0;display:grid;gap:.45rem;font-size:.9rem;line-height:1.4}
.pen-reference svg{width:100%;max-width:20rem;justify-self:center}
</style>
