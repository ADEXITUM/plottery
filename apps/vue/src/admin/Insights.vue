<script setup lang="ts">
import {computed,ref} from 'vue'
import {money,type Overview} from './model'
import DailyActivity from './DailyActivity.vue'

const props=defineProps<{data:Overview['insights']}>()
defineEmits<{pending:[];health:[]}>()
const period=ref<'today'|'month'>('month')
const stats=computed(()=>props.data[period.value])
const steps={visit:'Открыли главную',studio:'Открыли пробу',style:'Изменили почерк',photo:'Выбрали по фото',
  usb:'Подключили плоттер',start:'Запросили печать',printed:'Напечатали образец',satisfied:'Довольны листом',
  plans:'Открыли тарифы',ordered:'Оформили заказ',paid:'Оплатили',renewed:'Оплатили повторно'}
const max=computed(()=>Math.max(1,...Object.keys(steps).map(k=>stats.value[k as keyof typeof steps])))
const fraction=computed(()=>stats.value.printed?stats.value.converted/stats.value.printed:0)
const percent=computed(()=>stats.value.printed?fraction.value.toLocaleString('ru',{style:'percent',maximumFractionDigits:1}):'—')
const serviceIssue=computed(()=>props.data.health.missing||props.data.service?.open_incidents)
</script>
<template>
  <section class="panel insights">
    <header>
      <h2>От пробы до покупки</h2>
      <div class="period" role="group" aria-label="Период статистики">
        <button v-for="(label,key) in {today:'Сегодня',month:'30 дней'}" :key="key" :aria-pressed="period===key"
          @click="period=key">{{label}}</button>
      </div>
    </header>
    <div class="columns">
      <div class="funnel">
        <div v-for="(label,key,i) in steps" :key="key" class="stage" :class="{sale:i>=8}">
          <span>{{label}}</span><div><i :style="{width:100*stats[key]/max+'%',animationDelay:i*35+'ms'}"/></div><b>{{stats[key]}}</b>
        </div>
        <small>Уникальные участники за период по UTC. Шаги можно пропускать. Оценка листа добровольная, сообщили о проблеме — {{stats.retry}}.</small>
      </div>
      <div>
        <div class="conversion">
          <div class="donut">
            <svg viewBox="0 0 100 100" aria-hidden="true">
              <circle cx="50" cy="50" r="44"/>
              <circle v-if="fraction" class="share" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="100" :style="{strokeDashoffset:100-100*fraction}"/>
            </svg>
            <strong>{{percent}}</strong>
          </div>
          <div><h3>Купили после печати</h3>
            <p v-if="stats.printed">{{stats.converted}} из {{stats.printed}} оплатили после пробы за период.</p>
            <p v-else>За этот период ещё нет завершённых проб.</p>
            <small>Активации из коробки учитываются отдельно.</small>
          </div>
        </div>
        <dl>
          <div><dt>Поступления</dt><dd>{{money(stats.gross)}}</dd></div>
          <div><dt>Возвраты</dt><dd>{{money(stats.refunded)}}</dd></div>
          <div><dt>Отменили сами</dt><dd>{{stats.cancelled}}</dd></div>
        </dl>
        <DailyActivity v-if="period==='month'" :days="data.daily"/>
        <div v-else class="today">
          <h3>Сейчас</h3>
          <p>Ошибки USB за 15 минут · {{data.health.usbErrors}}</p>
          <p>Оплачено без выдачи Pro · {{data.health.missing}}</p>
          <button class="action" @click="$emit('health')">Открыть мониторинг →</button>
        </div>
      </div>
    </div>
    <details>
      <summary :class="{alarm:serviceIssue}">Ошибки за период{{serviceIssue?' · Требуется внимание':''}}</summary>
      <p>За период столкнулись с ошибкой в браузере {{stats.appError}} · USB в пробе {{stats.usbError}} · USB в студии {{stats.studioUsbError}}</p>
      <button class="action" @click="$emit('health')">Мониторинг и выдача Pro →</button>
    </details>
    <button v-if="data.health.waiting" class="action alarm" @click="$emit('pending')">Ждут оплаты больше суток · {{data.health.waiting}} →</button>
  </section>
</template>
<style scoped>
.insights{margin-bottom:16px;font-variant-numeric:tabular-nums}
header{display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:18px}
.period{display:flex;padding:4px;border:1px solid var(--line);border-radius:10px;background:var(--board)}
.period button{font-size:.86rem;padding:7px 12px;border-radius:7px;color:var(--muted);font-weight:650}
.period button[aria-pressed=true]{color:var(--accent);background:var(--tint)}
.columns{display:grid;grid-template-columns:1fr 1fr;gap:clamp(20px,4vw,66px);font-size:.9rem}
.funnel{border-right:1px solid var(--line);padding-right:clamp(20px,4vw,66px)}
.stage{display:grid;grid-template-columns:min(57%,170px) 1fr minmax(25px,auto);align-items:center;gap:12px;margin-bottom:10px}
.stage b{text-align:right}
.stage div,i{height:8px;border-radius:6px;display:block;background:#0d1728}
i{transform-origin:left;background:linear-gradient(95deg,#5075bf,#90baff);transition:width .6s ease;animation:grow .56s ease both}
.sale i{background:linear-gradient(95deg,#228e90,var(--accent))}
.stage:nth-child(5),.stage:nth-child(9){margin-top:18px}
.conversion{display:flex;gap:20px;align-items:center}
.conversion h3{font-size:1.1rem}
.donut{width:116px;aspect-ratio:1;display:grid;place-items:center;flex:none}
svg,strong{grid-area:1/1}
svg{width:100%;transform:rotate(-90deg);stroke:#293b52;fill:none;stroke-width:8}
.share{stroke:var(--accent);transition:stroke-dashoffset .68s;animation:draw .82s ease-out}
strong{font-size:1.35rem;font-weight:760;color:var(--accent);letter-spacing:-.045em}
dl{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:20px 0}
dt{font-size:.81rem;color:var(--muted)}
dd{margin:4px 0;font-size:1.1rem;font-weight:725}
.today{padding-top:20px;border-top:1px solid var(--line)}
.action{color:var(--accent);font-weight:650;padding:9px 0}
.alarm{color:var(--pending)}
p{margin:9px 0}
small{color:var(--muted);font-size:.82rem}
details{border-top:1px solid var(--line);margin-top:16px;padding-top:12px;font-size:.88rem}
summary{cursor:pointer;font-weight:600}
@keyframes grow{from{transform:scaleX(0)}}
@keyframes draw{from{stroke-dashoffset:100}}
@media(prefers-reduced-motion:reduce){i,.share{animation:none;transition:none}}
@media(max-width:850px){.columns{grid-template-columns:minmax(0,1fr)}.funnel{border:0;padding:0}.stage{font-size:.84rem}.conversion{gap:12px}.donut{width:96px}strong{font-size:1.05rem}}
@media(max-width:440px){dl{display:block}dl div{display:flex;justify-content:space-between;align-items:center;gap:8px}dd{font-size:.96rem}.conversion h3{font-size:1rem}.conversion p{font-size:.82rem}}
</style>
