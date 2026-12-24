<script setup lang="ts">
import {computed,nextTick,ref} from 'vue'
import type {Theme} from '../data/model'

const theme=defineModel<Theme>({required:true})
const night=computed(()=>theme.value==='tide')
// Restoring a saved theme on startup should not play the transition.
const animated=ref(false)
let active:{transition:ViewTransition,target:Theme}|undefined

function toggle(event:MouseEvent){
  // A second click can arrive before the browser captures the first frame.
  const target=(active?.target??theme.value)==='tide'?'apricot':'tide'
  const root=document.documentElement
  active?.transition.skipTransition()
  active=undefined
  root.classList.remove('theme-reveal')
  animated.value=true
  if(!document.startViewTransition||matchMedia('(prefers-reduced-motion: reduce)').matches){
    theme.value=target
    return
  }

  const button=(event.currentTarget as HTMLButtonElement).getBoundingClientRect()
  const x=button.left+button.width/2,y=button.top+button.height/2
  const radius=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y))
  const transition=document.startViewTransition(async()=>{
    if(active?.transition!==transition)return
    // Capture only the old page so the live button still receives taps.
    root.style.setProperty('--theme-center',x+'px '+y+'px')
    root.style.setProperty('--theme-radius',Math.ceil(radius)+'px')
    root.classList.add('theme-reveal')
    theme.value=target
    await nextTick()
  })
  active={transition,target}
  // Skipping a transition rejects ready even though the update succeeds.
  transition.ready.catch(()=>{})
  transition.finished.then(()=>{
    if(active&&active.transition!==transition)return
    active=undefined
    root.classList.remove('theme-reveal')
    root.style.removeProperty('--theme-center')
    root.style.removeProperty('--theme-radius')
  })
}
</script>

<template>
  <button type="button" class="theme-switch" :class="{night,animated}"
    :aria-label="night?'Светлая тема Абрикос':'Тёмная тема Прилив'"
    :title="night?'Включить Абрикос':'Включить Прилив'"
    @click="toggle">
    <svg viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id="theme-sky" x2="0" y2="1">
          <stop stop-color="#62aeff"/><stop offset=".56" stop-color="#c3e6ff"/><stop offset=".85" stop-color="#ffdab1"/>
        </linearGradient>
        <linearGradient id="theme-dusk" x2="0" y2="1">
          <stop stop-color="#171d52"/><stop offset=".6" stop-color="#414b9b"/><stop offset="1" stop-color="#7d9fff"/>
        </linearGradient>
        <linearGradient id="theme-sun" x2=".3" y2="1">
          <stop stop-color="#fff7a4"/><stop offset=".55" stop-color="#ffcf52"/><stop offset="1" stop-color="#ff963a"/>
        </linearGradient>
        <mask id="theme-phase">
          <circle cx="20" cy="20" r="10" fill="white"/>
          <circle class="shade" cx="25" cy="16" r="8.5" fill="black"/>
        </mask>
        <path id="theme-star" d="M0-3Q.5-.5 2.7 0 .5.5 0 3-.5.5-2.7 0-.5-.5 0-3"/>
      </defs>
      <path fill="url(#theme-sky)" d="M0 0h40v40H0z"/>
      <path class="dusk" fill="url(#theme-dusk)" d="M0 0h40v40H0z"/>
      <g class="stars" fill="#e4ffff">
        <use href="#theme-star" x="10" y="9"/>
        <use href="#theme-star" transform="translate(33 21) scale(.65)"/>
        <circle cx="6" cy="20" r=".8"/><circle cx="21" cy="5" r=".8"/>
        <circle cx="31" cy="10" r=".8"/>
      </g>
      <path class="clouds" fill="#fff" d="M-2 16q0-3 3-3a4 4 0 0 1 8 0q3 0 3 3Z M27 24q0-3 3-3a4 4 0 0 1 8 0q3 0 3 3Z"/>
      <path class="swell" d="M-18 30Q-8 25 4 29T28 30T52 30V40H-18Z"/>
      <path class="wave" d="M-4 33Q6 29 21 34T48 34T75 34V40H-4Z"/>
      <g class="orb">
        <g mask="url(#theme-phase)">
          <circle cx="20" cy="20" r="10" fill="#ebfcff"/>
          <circle class="sun" cx="20" cy="20" r="9.5" fill="url(#theme-sun)" stroke="#fff6ce"/>
        </g>
        <use class="spark" href="#theme-star" x="25" y="16" fill="#fff"/>
      </g>
    </svg>
  </button>
</template>

<style>
@property --theme-hole{
  syntax:"<length>";
  initial-value:0px;
  inherits:false;
}
.theme-reveal{view-transition-name:none}
.theme-reveal :is(button,a,.composer){transition-property:transform}
.theme-reveal::view-transition{pointer-events:none}
.theme-reveal::view-transition-old(root){
  animation:theme-circle .6s ease-out both;
  mask-image:radial-gradient(circle at var(--theme-center),transparent var(--theme-hole),black calc(var(--theme-hole) + 1px))
}
@keyframes theme-circle{
  from{--theme-hole:0px}
  to{--theme-hole:var(--theme-radius)}
}
</style>

<style scoped>
.theme-switch{width:40px;height:40px;padding:0;flex:none;display:block;border-radius:50%}
.theme-switch:hover:enabled{filter:none}
@media(max-width:580px){
  .theme-switch{margin-inline:4px}
}
svg{display:block;width:100%;height:100%;border-radius:50%}
.swell{fill:#71b4ef}
.wave{fill:#3684db}
.night .swell{fill:#42b3c4;transform:translateX(15px)}
.night .wave{fill:#165388;transform:translateX(-19px)}
.orb{transform-origin:20px 20px}
.shade{transform:translate(16px,-12px)}
.night .shade{transform:none}
.spark{transform-origin:25px 16px;transform:scale(0) rotate(-60deg)}
.night .spark{transform:none}
.dusk,.stars,.night .sun,.night .clouds{opacity:0}
.stars{transform:translate(-5px,-10px)}
.night .dusk,.night .stars{opacity:1;transform:none}
.night .clouds{transform:translate(18px,6px)}
@media(hover:hover) and (prefers-reduced-motion:no-preference){
  .theme-switch:hover .orb{transform:scale(1.07)}
}
@media(prefers-reduced-motion:no-preference){
  .theme-switch:active .orb{transform:scale(.91)}
  .orb{transition:transform .18s ease-out}
  .animated .shade{transition:transform .5s ease-in-out}
  .animated .spark{transition:transform .16s ease-in}
  .animated.night .spark{transition:transform .25s .29s cubic-bezier(.3,.2,.3,1.4)}
  .animated .sun,.animated .dusk{transition:opacity .44s}
  .animated .clouds,.animated .stars{transition:transform .55s ease-in-out,opacity .36s}
  .animated .wave,.animated .swell{transition:transform .6s cubic-bezier(.3,.1,.25,1),fill .45s}
}
</style>
