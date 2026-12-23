<script setup lang="ts">
import {onMounted,onUnmounted,ref} from 'vue'
import Icon from '../components/Icon.vue'
import {engine} from '../handwriting/engine'
import {blankState} from '../data/model'

// Orthographic projection. The nib, bridge and visible ink all follow the same curve.
const axis='matrix(.94 .36 -.49 .76 0 0)'
const plane='matrix(.94 .36 -.49 .76 330 35)'
const {page}=engine.render('Привет, мир!',blankState().handwriting.hand)
page.setAttribute('width','314')
page.setAttribute('height','84')
page.setAttribute('x','39')
page.setAttribute('y','184')
page.firstElementChild?.setAttribute('stroke','#224eab')
page.firstElementChild?.setAttribute('stroke-width','2.3')
const lettering=page.outerHTML
const line=ref<SVGGElement>(),head=ref<SVGGElement>(),bridge=ref<SVGGElement>()
const playing=ref(false)
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let frame=0,elapsed=0,last=0,visible=true
let observer:IntersectionObserver|undefined
const pen=ref<SVGGElement>()
const duration=17000,beginHold=1900,endHold=4000
let length=0
const strokes:{path:SVGPathElement;start:number;size:number;travel:number;matrix:DOMMatrix;first:DOMPoint;last:DOMPoint;shown:number;scale:number}[]=[]
function prepare(){
  const inverse=line.value!.getScreenCTM()!.inverse()
  for(const path of line.value!.querySelectorAll('path')){
    const size=path.getTotalLength()
    if(!size)continue
    const matrix=inverse.multiply(path.getScreenCTM()!)
    const first=path.getPointAtLength(0).matrixTransform(matrix)
    const last=path.getPointAtLength(size).matrixTransform(matrix)
    const scale=Math.hypot(matrix.a,matrix.b)
    const prev=strokes.at(-1)?.last
    const travel=prev?Math.max(6,Math.hypot(prev.x-first.x,prev.y-first.y)*.8):0
    length+=travel
    strokes.push({path,start:length,size,travel,matrix,first,last,shown:-1,scale})
    length+=size*scale
  }
}
let drawn=-1
function draw(){
  const t=elapsed%(2*duration+beginHold+endHold)-beginHold
  const fraction=Math.max(0,Math.min(1,t<duration?t/duration:(2*duration+endHold-t)/duration))
  if(drawn===fraction||!strokes.length)return
  drawn=fraction
  // A short eased lead-in/out, then constant travel in paper coordinates.
  const edge=Math.min(fraction,1-fraction)
  const u=(edge<.08?edge*edge/.16:edge-.04)/.92
  const distance=length*(fraction<=.5?u:1-u)
  let {x,y}=strokes.at(-1)!.last,lift=0
  for(const [i,stroke] of strokes.entries()){
    const {path,start,size,matrix,first,scale,travel}=stroke
    const current=Math.max(0,Math.min(size,(distance-start)/scale))
    if(current!==stroke.shown){
      stroke.shown=current
      path.style.visibility=current?'visible':'hidden'
      path.style.strokeDasharray=current+' '+(size+1)
    }
    if(distance>=start&&distance<=start+size*scale+1e-6){
      const pt=path.getPointAtLength(current).matrixTransform(matrix)
      x=pt.x;y=pt.y
    }else if(travel&&distance>=start-travel-1e-6&&distance<start){
      const prev=strokes[i-1].last
      const part=1-(start-distance)/travel
      const mix=part*part*(3-2*part)
      x=prev.x+(first.x-prev.x)*mix
      y=prev.y+(first.y-prev.y)*mix
      lift=4*Math.sin(Math.PI*part)
    }
  }
  bridge.value!.setAttribute('transform','translate('+(-.49*y)+' '+(.76*y)+')')
  head.value!.setAttribute('transform','translate('+(330+.94*x)+' '+(35+.36*x)+')')
  pen.value!.setAttribute('transform','translate(0 '+(-lift)+')')
}
function animate(time:number){
  elapsed+=last?Math.min(48,time-last):0
  last=time
  draw()
  frame=requestAnimationFrame(animate)
}
function schedule(){
  last=0
  cancelAnimationFrame(frame)
  if(playing.value&&visible)frame=requestAnimationFrame(animate)
}
function toggle(){
  playing.value=!playing.value
  schedule()
}
function stopMotion(){
  if(!reduced.matches)return
  playing.value=false
  elapsed=duration+beginHold
  schedule()
  draw()
}
onMounted(()=>{
  prepare()
  observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule()})
  observer.observe(line.value!.ownerSVGElement!)
  reduced.addEventListener('change',stopMotion)
  if(reduced.matches)stopMotion()
  else{draw();toggle()}
})
onUnmounted(()=>{cancelAnimationFrame(frame);observer?.disconnect();reduced.removeEventListener('change',stopMotion)})
</script>

<template>
  <figure class="machine-art">
    <svg class="model" viewBox="0 -14 800 640" role="img" aria-label="Иллюстрация пишущего плоттера. На листе горы, надпись «Привет, мир!» и росчерк синей ручкой.">
      <defs>
        <linearGradient id="pt-edge" x2="1" y2=".55">
          <stop stop-color="#395374"/><stop offset=".17" stop-color="#18263f"/><stop offset=".48" stop-color="#334766"/>
          <stop offset=".6" stop-color="#829bbb"/><stop offset=".72" stop-color="#344967"/><stop offset="1" stop-color="#162338"/>
        </linearGradient>
        <linearGradient id="pt-side">
          <stop stop-color="#415c7c"/><stop offset=".024" stop-color="#1d2b44"/><stop offset=".8" stop-color="#0e1827"/>
          <stop offset=".98" stop-color="#485f7b"/><stop offset="1" stop-color="#122338"/>
        </linearGradient>
        <linearGradient id="pt-bed" x2=".7" y2="1">
          <stop stop-color="#15273c"/><stop offset=".5" stop-color="#21354f"/><stop offset="1" stop-color="#344b66"/>
        </linearGradient>
        <linearGradient id="pt-sheet" x1="1" y1="0" x2=".2" y2="1">
          <stop stop-color="#fcfcff"/><stop offset=".7" stop-color="#e5ebfa"/><stop offset="1" stop-color="#bdcfea"/>
        </linearGradient>
        <linearGradient id="pt-metal">
          <stop stop-color="#394c64"/><stop offset=".16" stop-color="#9aafca"/><stop offset=".32" stop-color="#e8f4ff"/>
          <stop offset=".43" stop-color="#98b1d0"/><stop offset=".74" stop-color="#405472"/><stop offset="1" stop-color="#16243c"/>
        </linearGradient>
        <linearGradient id="pt-rail" x2="0" y2="1">
          <stop stop-color="#263850"/><stop offset=".17" stop-color="#a2b8d3"/><stop offset=".38" stop-color="#ebfaff"/>
          <stop offset=".5" stop-color="#91abc9"/><stop offset="1" stop-color="#243854"/>
        </linearGradient>
        <linearGradient id="pt-pen">
          <stop stop-color="#124a86"/><stop offset=".14" stop-color="#3376e5"/><stop offset=".28" stop-color="#7cafff"/>
          <stop offset=".45" stop-color="#285cd3"/><stop offset=".86" stop-color="#0b235f"/><stop offset="1" stop-color="#12438f"/>
        </linearGradient>
        <pattern id="pt-grid" width="17" height="17" patternUnits="userSpaceOnUse">
          <path d="M17 0H0V17" fill="none" stroke="#7eafe4" stroke-width=".93"/>
        </pattern>
        <pattern id="pt-ruler" width="8" height="10" patternUnits="userSpaceOnUse"><path stroke="#8aa1bb" d="M0 0h6M0 5h3"/></pattern>
        <pattern id="pt-belt" width="5" height="10" patternUnits="userSpaceOnUse"><path stroke="#8799b2" stroke-width="1.2" d="M2 0v9"/></pattern>
        <filter id="pt-shadow" x="-40%" y="-100%" width="180%" height="300%"><feGaussianBlur stdDeviation="14"/></filter>
        <filter id="pt-blur" x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="4"/></filter>
        <g id="pt-screw">
          <circle r="4" fill="#080e1d" stroke="#53667e" stroke-width="1.4"/>
          <path stroke="#8497ae" d="M-2 0h4M0-2v4"/>
        </g>
        <g id="pt-mount">
          <rect width="44" height="47" x="-20" y="-9" rx="6" fill="url(#pt-side)" stroke="#0a1526"/>
          <rect width="44" height="31" x="-20" y="-20" rx="5" fill="url(#pt-edge)" stroke="#7892b1"/>
          <use href="#pt-screw" x="-10" y="-9"/><use href="#pt-screw" x="13" y="-9"/>
          <path d="M-13 21h30m-30 4h30m-30 4h30" stroke="#070f1f" stroke-width="2"/>
        </g>
      </defs>
      <!-- A layered chassis and recessed, ruled drawing surface. -->
      <g :transform="plane">
        <rect x="-15" y="60" width="429" height="488" rx="27" fill="#01050f" opacity=".85" filter="url(#pt-shadow)"/>
        <rect x="-22" y="-3" width="430" height="504" rx="16" fill="#090f1c"/>
        <rect v-for="h in 12" :key="h" x="-26" y="-25" width="440" height="520" rx="17" fill="url(#pt-side)" :transform="'translate('+(13-h)*1.5+' '+(13-h)*2.47+')'"/>
        <rect x="-26" y="-25" width="440" height="520" rx="17" fill="url(#pt-edge)" stroke="#7996bc" stroke-width="2"/>
        <rect x="-21" y="-20" width="430" height="510" rx="14" fill="url(#pt-bed)" stroke="#131f34" stroke-width="2"/>
        <rect width="368" height="454" x="10" y="0" rx="5" fill="#0e1c2c" stroke="#5c728f"/>
        <rect width="364" height="450" x="12" y="2" rx="4" fill="url(#pt-grid)" opacity=".5"/>
        <rect x="364" y="9" width="8" height="430" fill="url(#pt-ruler)"/>
        <rect x="33" y="14" width="326" height="429" rx="3" filter="url(#pt-blur)" fill="#070e1c"/>
        <rect x="31" y="10" width="326" height="429" rx="2" fill="url(#pt-sheet)"/>
        <rect x="31" y="10" width="326" height="429" fill="url(#pt-grid)" opacity=".68"/>
        <path d="M332 10v429" stroke="#dc96ac" stroke-width="1"/>
        <g stroke="#2853a0" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" fill="none">
          <path d="M69 162l19-10 12-14 9 4 32-35 8 6 32-41 20 27 9-4 26 35 14-17 38 38 21 11M79 163q14-3 44 0t64-2q51 3 100 0"/>
          <path d="M98 156l19-9 19-21 5-19 16 20 11-8 15-40-1 35 13 18 7-32 7 14 10 5 13 27 20-27 4 13 18 19m-118-28-15 24-12 8m57-38-11 30m37-18 10 23"/>
          <path d="M221 99a26 26 0 1 1 46 20m-30-50-3-9m18 8 2-10m11 16 7-8m3 20 8-3m-4 16h8m-9 9 8 5M113 84q8-3 13 3 5-8 12-8m-37 22q6-3 9 1 3-5 9-6"/>
          <path d="M120 173h45m14 0h53m-89 7h70m-47 6h27m21-7h27" opacity=".8"/>
        </g>
        <g ref="line"><g v-html="lettering"/>
        <path d="M81 289C167 264 274 270 257 280S109 304 160 293Q217 280 290 284" stroke="#1d4eb5" stroke-linecap="round" fill="none" stroke-width="2.4"/></g>
        <g v-for="x in [-10,392]" :key="x" :transform="'translate('+x+' 0)'">
          <rect x="-9" y="-10" width="26" height="478" rx="5" fill="#0b1220" stroke="#526884"/>
          <rect x="-5" y="-9" width="12" height="468" rx="4" fill="url(#pt-metal)"/>
          <rect x="11" y="-9" width="4" height="465" fill="#2d4158"/>
          <use href="#pt-mount"/><use href="#pt-mount" y="442"/>
        </g>
        <text x="190" y="480" text-anchor="middle" font-size="12" letter-spacing="5" font-weight="800" fill="#a6bad5">PLOTTERY</text>
        <g transform="translate(333 473)">
          <rect x="-22" y="-8" width="44" height="16" rx="8" fill="#0d192b"/>
          <circle r="8" fill="#52ffed" filter="url(#pt-blur)"/><circle r="4" fill="#a0fff1"/>
        </g>
      </g>
      <!-- Translate the bridge on its two guides, then the pen along the bridge. -->
      <g ref="bridge">
        <g :transform="plane">
          <rect x="-26" y="77" width="440" height="63" fill="#071c46" opacity=".42" filter="url(#pt-shadow)"/>
          <rect x="0" y="67" width="394" height="41" rx="5" fill="#121d32" stroke="#3f5674" stroke-width="2"/>
          <rect x="-22" y="33" width="433" height="44" rx="5" fill="url(#pt-edge)" stroke="#7b95b3"/>
          <rect x="-2" y="41" width="390" height="13" fill="url(#pt-rail)" rx="3"/>
          <rect x="-5" y="58" width="396" height="14" fill="#0c1728"/>
          <rect x="-5" y="60" width="396" height="9" fill="url(#pt-belt)"/>
          <rect x="-1" y="77" width="396" height="9" fill="url(#pt-rail)"/>
          <rect x="-1" y="91" width="396" height="7" fill="#050a13"/>
          <g v-for="x in [-14,392]" :key="x" :transform="'translate('+x+' 53)'">
            <rect x="-26" y="-28" width="54" height="96" rx="6" fill="url(#pt-side)" stroke="#1a2b40"/>
            <rect x="-29" y="-33" width="54" height="72" rx="6" fill="url(#pt-edge)" stroke="#819cbc"/>
            <use href="#pt-screw" x="-18" y="-22"/><use href="#pt-screw" x="14" y="-22"/>
            <use href="#pt-screw" x="-18" y="26"/><use href="#pt-screw" x="14" y="26"/>
            <rect x="-16" y="-7" width="31" height="9" rx="3" fill="#0a1427"/>
            <rect x="-13" y="-5" width="25" height="5" rx="2" fill="#4bf6d0" filter="url(#pt-blur)"/>
            <rect x="-13" y="-4" width="25" height="3" rx="1" fill="#8ffff0"/>
          </g>
        </g>
        <g ref="head"><ellipse cx="-3" cy="16" rx="29" ry="10" opacity=".26" filter="url(#pt-blur)"/>
          <g :transform="axis">
            <rect x="-29" y="43" width="74" height="86" rx="6" fill="#0c182d" stroke="#0c1729"/>
            <rect x="-42" y="21" width="77" height="82" rx="7" fill="url(#pt-edge)" stroke="#8aa0bc"/>
            <rect x="-42" y="26" width="77" height="5" rx="2" fill="#63e8da"/>
            <use href="#pt-screw" x="-30" y="91"/><use href="#pt-screw" x="23" y="91"/>
          </g>
          <path d="M-57 34v-56l17-27 54 15-1 47-39 28Z" fill="url(#pt-side)" stroke="#071021"/>
          <path d="M-57-22l17-27 54 15-17 27Z" fill="url(#pt-edge)" stroke="#7590af"/>
          <path d="M-48-10l18 5m-18 2 18 5m-18 2 18 5" stroke="#050d1e" stroke-width="3"/>
          <path d="M-19 4 0 0" stroke="#162953" stroke-width="5" opacity=".55" filter="url(#pt-blur)"/>
          <g ref="pen"><path fill="url(#pt-metal)" stroke="#1a2d56" stroke-width=".6" d="M-8-36h16v15L1 0h-2l-7-21Z"/>
          <rect x="-11" y="-189" width="22" height="158" rx="6" fill="url(#pt-pen)" stroke="#5b89ec"/>
          <ellipse cy="-185" rx="10.7" ry="5" fill="#548bff" stroke="#9ebfff"/>
          <ellipse cy="-185" rx="7" ry="3" fill="#182d62"/>
          <rect x="-11" y="-165" width="22" height="5" rx="2" fill="url(#pt-metal)"/>
          <path d="M-5-155v62" stroke="#d4ecff" stroke-linecap="round" opacity=".6"/>
          </g>
          <g v-for="y in [-87,-49]" :key="y" :transform="'translate(0 '+y+')'">
            <path d="M-20-4h39v13c0 12-39 12-39 0Z" fill="url(#pt-metal)" stroke="#192e43"/>
            <ellipse cy="-4" rx="19" ry="8.5" fill="#91a6c3"/>
            <ellipse cy="-4" rx="12.5" ry="5.5" fill="#111b31"/>
            <path d="M-11-16h22v12c0 6-22 6-22 0Z" fill="url(#pt-pen)"/>
            <circle cx="18" cy="8" r="5" fill="#15253c" stroke="#839ab7"/>
          </g>
        </g>
      </g>
    </svg>
    <button class="motion" :aria-label="playing?'Приостановить письмо':'Продолжить письмо'" @click="toggle"><Icon :name="playing?'pause':'play'"/></button>
  </figure>
</template>

<style scoped>
.machine-art{position:relative;margin:0;isolation:isolate;perspective:1000px}
.machine-art:before{content:'';position:absolute;inset:-15% -6%;z-index:-2;mask-image:radial-gradient(ellipse closest-side,#000 55%,transparent);background:radial-gradient(ellipse at 67% 42%,#497bef62,transparent 53%),radial-gradient(ellipse at 35% 67%,#14cdb449,transparent 47%)}
.machine-art:after{content:'';position:absolute;inset:-14% -12%;z-index:-1;background:radial-gradient(#7abaf34d .8px,transparent 1px) 0 0 / 20px 20px;mask-image:radial-gradient(ellipse,#000 15%,transparent 73%)}
.model{width:100%;height:auto;display:block;overflow:visible;animation:approach 1.2s cubic-bezier(.22,1,.36,1) both}
.motion{position:absolute;bottom:9%;right:7%;display:grid;place-items:center;width:36px;height:36px;border:1px solid #a4c4e535;border-radius:50%;color:#bad4ee;background:#10203966}
.motion:hover{color:var(--accent)}
.motion .icon{width:14px;height:14px}
@keyframes approach{from{transform:translateY(10px) rotate(2deg) scale(.96)}}
@media(prefers-reduced-motion:reduce){.model{animation:none}}

</style>
