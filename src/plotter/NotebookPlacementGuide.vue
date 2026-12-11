<script setup lang="ts">
import {ref} from 'vue'

defineProps<{side:'upper'|'lower';steps:string[];byEdges?:boolean;confirm?:boolean}>()
const emit=defineEmits<{confirm:[]}>()
const replay=ref(0)
</script>

<template>
  <section class="placement-guide" aria-labelledby="placement-title">
    <figure>
      <svg :key="replay" viewBox="0 0 320 278" role="img" aria-label="Разворот на столе, вид сверху. Две пронумерованные метки обозначают линии совмещения.">
        <defs>
          <pattern id="guide-cells" width="8" height="8" patternUnits="userSpaceOnUse" x="86" y="31">
            <path d="M8 0H0V8" fill="none" stroke="#b5c9c3" stroke-width=".65"/>
          </pattern>
        </defs>
        <rect x="67" y="22" width="178" height="230" rx="8" fill="#dbe8e3" stroke="#5d7775" stroke-width="1.4"/>
        <rect x="79" y="31" width="154" height="207" fill="#f2f7f3" stroke="#69817e"/>
        <g class="guide-paper">
          <rect x="87" y="30" width="146" height="222" rx="2" fill="#f5f5e7" stroke="#647d76"/>
          <path :d="side==='lower'?'M88 141h144v110H88z':'M88 31h144v110H88z'" fill="#fffdf1" stroke="#297a71" stroke-width="1.3"/>
          <path d="M88 31h144v220H88z" fill="url(#guide-cells)"/>
          <path d="M88 42h144M88 239h144" stroke="#b95d70" stroke-width="1"/>
          <path d="M87 141h146" stroke="#677d78" stroke-width="1.2"/>
          <text x="155" y="89" text-anchor="middle" fill="#263f3e" font-size="12">Правая</text>
          <text x="155" y="199" text-anchor="middle" fill="#263f3e" font-size="12">Левая</text>
        </g>
        <g v-if="byEdges" class="edge-markers">
          <path d="M233 32v218M88 252h144" fill="none" stroke="#12645b" stroke-width="2.8"/>
          <path d="M259 100h-21m5-4-5 4 5 4M160 274v-17m-4 5 4-5 4 5" fill="none" stroke="#12645b" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="270" cy="100" r="10" fill="#12645b"/><text x="270" y="104" text-anchor="middle" fill="white">1</text>
          <circle cx="140" cy="266" r="10" fill="#12645b"/><text x="140" y="270" text-anchor="middle" fill="white">2</text>
        </g>
        <g v-else class="edge-markers">
          <path d="M94 32v218M88 141h144" fill="none" stroke="#12645b" stroke-width="2.5" stroke-dasharray="5 2"/>
          <path d="M72 82h19M237 141h21" fill="none" stroke="#12645b" stroke-width="1.7"/>
          <circle cx="62" cy="82" r="10" fill="#12645b"/><text x="62" y="86" text-anchor="middle" fill="white">1</text>
          <circle cx="269" cy="141" r="10" fill="#12645b"/><text x="269" y="145" text-anchor="middle" fill="white">2</text>
        </g>
      </svg>
      <figcaption>Вид на стол сверху</figcaption>
    </figure>
    <div class="instructions">
      <h3 id="placement-title">Тетрадь верхом влево</h3>
      <ol><li v-for="instruction in steps" :key="instruction">{{instruction}}</li></ol>
      <div class="buttons">
        <button v-if="confirm" class="primary" @click="emit('confirm')">Тетрадь уложена · к печати</button>
        <button class="link-btn replay" @click="replay++">Повторить анимацию</button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.placement-guide{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:clamp(14px,3vw,28px);align-items:center}
figure{margin:0;padding:.5rem .5rem .7rem;border:1px solid var(--line);border-radius:12px;background:var(--board)}
svg{display:block;width:100%;max-height:clamp(195px,45dvh,410px)}
figcaption{text-align:center;color:var(--muted);font-size:.84rem}
.instructions h3{margin:0 0 .7rem;font-size:1.3rem}
.instructions ol{padding-left:1.25rem;margin:0;display:grid;gap:.55rem;line-height:1.45}
.instructions li::marker{color:var(--accent);font-weight:700}
.buttons{display:flex;align-items:center;gap:.75rem;flex-wrap:wrap;margin-top:1.15rem}
.guide-paper{animation:align-paper 1.65s ease-out both}
.edge-markers{animation:show-edges 1.65s ease-out both;font-size:11px;font-weight:700}
@keyframes align-paper{0%,15%{transform:translate(-10px,-9px)}48%{transform:translate(0,-9px)}74%,100%{transform:none}}
@keyframes show-edges{0%,35%{opacity:0}75%,100%{opacity:1}}
@media(max-width:640px){.placement-guide{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){.guide-paper,.edge-markers{animation:none}.replay{display:none}}
</style>
