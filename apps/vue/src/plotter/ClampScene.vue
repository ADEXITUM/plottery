<script setup lang="ts">
import {ref} from 'vue'
defineProps<{views?:boolean;catalog?:boolean}>()
const paused=ref(false),view=ref('top')
</script>
<template>
  <figure :class="{paused,catalog}" :data-view="view">
    <div class="stage" role="img" :aria-label="catalog?'Пишущая машина с прижимом слева и продольной направляющей, вид сверху':'Штатная прищепка снимается слева, маленький канцелярский зажим крепится у правого края вне хода каретки.'">
      <div class="bed">
        <div class="base">
          <div v-for="k in 4" :key="k" class="foot" :style="{left:k%2?'2%':'92%',top:k<3?'2%':'93%'}"><i v-for="n in 10" :key="n" :style="{transform:'translateZ('+n*.46+'cqw)'}"/></div>
          <div class="board"><b v-for="j in 4" :key="j" :style="{top:j*18+'%'}"/><i/><span/><em/></div>
          <svg class="wires" viewBox="0 0 100 80" fill="none"><path v-for="j in 5" :key="j" :d="'M48 6 C 4 6 '+(-10+j*5)+' '+(15+j*12)+' 58 '+(15+j*10)" stroke="#040b14" stroke-width="4"/><path d="M48 6 C-2 5 2 54 58 55" stroke="#506171" stroke-width="1.2"/></svg>
          <div class="bolts"/><div class="bolts second"/>
        </div>
        <div class="deck"><i class="wall"/><i class="wall rear"/><b class="edge"/><b class="edge far"/></div>
        <div class="grid"><div v-if="!catalog" class="paper"></div></div>
        <div class="stock"><b/><b/><span/><i/><em/></div>
        <div class="rail"><u/><u class="right"/><i/><i/><div class="front"><b/></div><div class="motor"><div class="loop"/><div class="shell"/><div class="shell side"/><div class="grip"><div class="pen"/><div class="pen cross"/></div></div></div>
        <div v-if="!catalog" class="clip"><i/><i/></div>
      </div>
    </div>
    <div v-if="views" class="angles" role="group" aria-label="Ракурс плоттера">
      <button v-for="(title,key) in {top:'Зажимы',side:'Сбоку',front:'С торца',bottom:'Снизу'}" :key="key" type="button" :aria-pressed="view===key" @click="view=key">{{title}}</button>
    </div>
    <template v-if="!catalog">
    <figcaption v-if="view==='top'"><span>Слева · снять</span><span>Справа · закрепить</span>
      <button type="button" :aria-label="paused?'Запустить показ зажима':'Приостановить показ зажима'" @click="paused=!paused">{{paused?'▶':'Ⅱ'}}</button>
    </figcaption>
    <figcaption v-else>{{view==='bottom'?'Плата и разъёмы у края ребристого основания':view==='front'?'Мотор на торце продольной направляющей':'Подвижный держатель ручки и петля кабеля'}}</figcaption>
    </template>
  </figure>
</template>
<style scoped>
figure{margin:0;min-width:0;container-type:inline-size;background:radial-gradient(ellipse,#23436466,transparent 70%)}
.stage{perspective:180cqw;display:grid;place-items:center;height:83cqw;overflow:hidden}
.bed,.bed *{position:absolute;transform-style:preserve-3d;box-sizing:border-box}
.bed{position:relative;width:57cqw;height:72cqw;transform:rotateX(39deg) rotateZ(-13deg);transition:transform 1.15s cubic-bezier(.25,.75,.2,1);box-shadow:0 6cqw 8cqw #020512a8}
.deck{inset:0;background:linear-gradient(135deg,#475268,#202632 20%,#141923 80%,#344252);border-radius:1cqw;border:1px solid #61768b}
.wall,.edge,.rail u,.shell{display:block;background:repeating-linear-gradient(90deg,#101828 0 3cqw,#25364b 3.2cqw,#0c1220 3.5cqw);border:1px solid #38455a}
.wall{width:100%;height:5cqw;top:100%;transform-origin:top;transform:rotateX(-90deg)}
.rear{top:0}
.edge,.rail u{height:100%;width:5cqw;left:0;transform-origin:left;transform:rotateY(90deg);background:linear-gradient(90deg,#455264,#111b29 30%,#192230)}
.edge.far,.rail u.right{left:100%}
.rail u{width:2.7cqw}
.shell{height:7cqw;top:100%;width:100%;transform-origin:top;transform:rotateX(-90deg);background:linear-gradient(#182335,#434e5e 10%,#798694 24%,#364150 40%,#141f2f 42%)}
.shell.side{transform-origin:left;transform:rotateY(90deg);top:0;left:0;width:7cqw;height:100%}
.wires{width:29%;height:27%;top:7%;right:12%;transform:translateZ(2cqw)}
.front b{inset:0;box-shadow:0 0 0 .7cqw #101823;border-radius:.8cqw;background:radial-gradient(circle at 14% 14%,#334a59 3%,transparent 5%),radial-gradient(circle at 86% 14%,#334a59 3%,transparent 5%),radial-gradient(circle at 14% 86%,#334a59 3%,transparent 5%),radial-gradient(circle at 86% 86%,#334a59 3%,transparent 5%)}
.pen.cross{transform:rotateX(-76deg) translateY(35%) rotateY(90deg)}
.pen.cross:before{content:'';position:absolute;top:50%;left:-140%;width:380%;height:20%;background:linear-gradient(90deg,#112337,#e4e8f5,#121921);border-radius:1cqw}
.grid{inset:8% 5% 9% 18%;background-color:#162130;background-image:linear-gradient(#96abc74d 1px,transparent 1px),linear-gradient(90deg,#96abc74d 1px,transparent 1px);background-size:2cqw 2cqw;transform:translateZ(1px);border:1px solid #7d8ba2}
.paper{width:101%;height:51%;top:24%;background:repeating-linear-gradient(white 0 2cqw,#c0d6ef 2cqw calc(2cqw + 1px));transform:translateZ(1px);box-shadow:0 1cqw 1.5cqw #02061266}
.stock{width:12%;height:46%;top:26%;left:2%;border-radius:.7cqw;background:linear-gradient(90deg,#090c11,#424956 9%,#272e38 16%,#1b2230 80%,#333d49 92%,#15191e);box-shadow:.6cqw .8cqw 1cqw #0008;animation:remove 12s ease-in-out infinite}
.stock b{width:74%;height:6%;left:12%;top:5%;background:#121620;border:1px solid #465363;border-radius:1cqw}
.stock b+b{top:88%}
.stock span{inset:25% 6%;background:linear-gradient(90deg,#485461,#8c96a0 12%,#354251 22% 69%,#99a2ae 77%,#4c5767);border-radius:.5cqw;transform:translateZ(.7cqw);border:1px solid #333}
.stock i{inset:33% 40%;transform:translateZ(1.3cqw);background:repeating-linear-gradient(#353e48 0 .24cqw,#bbc2c9 .29cqw .48cqw);border-radius:.4cqw}
.stock em{inset:29% 70% 30% -21%;transform:translateZ(1.1cqw) rotateY(-23deg);background:linear-gradient(90deg,#45505d,#9ba6b0 55%,#404a54);border-radius:.5cqw}
.stock{transform:translateZ(.8cqw)}
.rail{top:-3%;bottom:-3%;left:28%;width:10%;transform:translateZ(4cqw);background:linear-gradient(90deg,#141828,#667589 7%,#161c2a 15% 38%,#080b0d 39% 62%,#222b38 65%,#566374 88%,#070e18 95%);border:1px solid #59677f;box-shadow:1cqw 3cqw 1.4cqw #0007}
.rail>i,.motor,.grip{background:linear-gradient(135deg,#434e60,#0c0f17 66%);border-radius:.9cqw;border:1px solid #596476;box-shadow:.25cqw .85cqw #060910}
.rail>i{inset:0 -50% auto;height:11%}.rail>i+i{top:90%}
.rail>i:before,.motor:before{content:'';position:absolute;inset:14%;background:radial-gradient(circle at center,#070a0c 16%,#455165 17% 27%,#171b20 29%);border:1px dotted #bbc6cf;border-radius:30%}
.motor{top:24%;width:200%;height:17%;left:-60%;transform:translateZ(3cqw)}
.grip{left:95%;width:75%;height:92%;background:linear-gradient(90deg,#191e2b,#384356,#070b15)}
.pen{width:26%;height:176%;left:38%;bottom:48%;transform-origin:bottom;transform:rotateX(-76deg) translateY(35%);background:linear-gradient(90deg,#03121b,#5294de,#172e53 70%,#070a15);border-radius:1cqw}
.pen:after{content:'';position:absolute;bottom:-12%;inset-inline:0;height:15%;background:silver;clip-path:polygon(0 0,100% 0,50% 100%)}
.clip{right:1%;width:7%;height:11%;top:55%;border-radius:.6cqw;background:linear-gradient(90deg,#0b554c,#69f6d8,#228a85);animation:attach 12s ease-in-out infinite}
.clip i{left:80%;width:170%;height:73%;top:14%;border:.38cqw solid #e7f7ff;border-radius:2cqw;transform-origin:left;transform:rotateY(-23deg)}.clip i+i{transform:rotateY(23deg)}
figcaption{display:flex;align-items:center;justify-content:center;gap:5%;font-size:clamp(.71rem,3.3cqw,.91rem);color:var(--muted)}
figcaption span+span{color:var(--accent)}
button{padding:6px;min-width:30px;color:inherit}
.angles{display:flex;flex-wrap:wrap;gap:5px;justify-content:center;margin-bottom:12px}
.angles button{padding:8px 11px;border-radius:12px;border:1px solid var(--line);font-size:.84rem}
.angles button[aria-pressed=true]{background:#134047;color:#78efdf;border-color:#58e5ce}
[data-view=bottom] .bed{transform:rotateY(180deg) rotateX(-12deg)}
[data-view=side] .bed{transform:rotateX(73deg) rotateZ(-79deg)}
[data-view=front] .bed{transform:rotateX(70deg) rotateZ(-5deg) scale(1.17)}
[data-view]:not([data-view=top]) :is(.stock,.clip){animation:none}
[data-view]:not([data-view=top]) .clip{display:none}
.base{inset:0;transform:translateZ(-5cqw) rotateY(180deg);background:linear-gradient(90deg,#0c141f 3%,#566681 6%,transparent 11%),linear-gradient(#0a111f 3%,#506176 6%,transparent 11%),#17202d;background-size:4cqw 4cqw;border:3px solid #3f495a;border-radius:1cqw}
.foot,.foot i{width:3.5cqw;height:3.5cqw;background:radial-gradient(circle,#364251,#080e19);border-radius:50%;border:1px solid #182332}
.board{width:23%;height:23%;top:10%;right:1%;background:repeating-linear-gradient(0deg,#161920 0 1cqw,#42474b 1.1cqw);border:1px solid #657082;transform:translateZ(1cqw);box-shadow:0 1cqw 1cqw #0009}
.board b{left:13%;width:18%;height:13%;background:#12141c;border:1px dashed #d8deec;box-shadow:-1.7cqw 0 #35559d}
.board i{inset:28% 12% 34% 41%;background:linear-gradient(120deg,#b4ada3,#e3d0ad,#b8af93)}
.board span{inset:68% -8% 10% 70%;background:linear-gradient(#8998ae,white,#74859d)}
.board em{inset:10% -7% 79% 76%;background:#0b0f18;box-shadow:-1.2cqw 0 .7cqw #ff4e46}
.bolts{width:17%;height:1cqw;top:39%;right:10%;background:linear-gradient(90deg,#121923,#c2c5ca);border-radius:1cqw}
.second{top:64%}
.front{inset:auto -40% 0;height:15%;background:linear-gradient(145deg,#bac5d8,#797e8c);border:3px solid #242d3d;transform-origin:bottom;transform:translateY(1cqw) rotateX(90deg) translateY(46%);border-radius:1cqw}
.front:after{content:'';position:absolute;inset:35%;background:#333c4c;border:1px solid silver;border-radius:50%}
.loop{width:117%;height:125%;border:1cqw dashed #475569;outline:.4cqw solid #111a27;border-radius:50%;left:-52%;transform:rotateY(65deg) translateZ(1.2cqw);background:transparent}
@media(prefers-reduced-motion:reduce){.bed{transition:none}}
@keyframes remove{0%,10%,100%{transform:translateZ(1cqw)}36%,76%{transform:translate3d(-12cqw,0,10cqw) rotateZ(-8deg);opacity:.5}}
@keyframes attach{0%,30%,90%,100%{transform:translate3d(13cqw,0,6cqw);opacity:0}48%,72%{transform:translateZ(.6cqw);opacity:1}}
.paused *{animation-play-state:paused}
@media(prefers-reduced-motion:reduce){.bed,.stock,.clip{animation:none}.stock{transform:translateX(-12cqw)}.clip{transform:translateZ(.6cqw)}figcaption button{display:none}}
.catalog .stage{perspective:none;height:91cqw}
.catalog .bed{transform:scale(1.09);box-shadow:1cqw 3cqw 6cqw #030a15ab}
.catalog .stock{animation:none;transform:translateZ(.8cqw)}
.catalog .front,.catalog .wall,.catalog .edge,.catalog .base{display:none}
.catalog .grid{inset:5% 4% 5% 16%;background-size:2.16cqw 2.16cqw}
.catalog .motor{top:12%}
.catalog .loop{transform:rotate(-25deg) scale(.82);top:-65%;left:-43%;border-color:#232b39;outline-color:#586375}
.catalog .grip{width:65%}
.catalog .pen{transform:none;inset:30% auto auto 28%;width:45%;height:32%;border-radius:50%;background:radial-gradient(#b5d2ff,#3368ad 53%,#142541 55%,#7294ab);outline:.4cqw solid #03091a}
.catalog .pen:after,.catalog .pen.cross{display:none}
</style>
