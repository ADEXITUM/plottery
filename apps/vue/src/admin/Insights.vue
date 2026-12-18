<script setup lang="ts">
import {computed,ref} from 'vue'
import {money,type Overview} from './model'

const props=defineProps<{data:Overview['insights']}>()
const period=ref<'today'|'month'>('month')
const stats=computed(()=>props.data[period.value])
const steps={visit:'Открыли демо',style:'Изменили почерк',usb:'Подключили плоттер',printed:'Напечатали образец',
  plans:'Открыли тарифы',ordered:'Оформили заказ',paid:'Оплатили',renewed:'Оплатили повторно'}
const max=computed(()=>Math.max(1,...Object.keys(steps).map(k=>stats.value[k as keyof typeof steps])))
const percent=computed(()=>stats.value.printed?
  (stats.value.converted/stats.value.printed).toLocaleString('ru',{style:'percent',maximumFractionDigits:1}):'—')
</script>
<template>
  <section class="panel insights">
    <header>
      <h2>От пробы до покупки</h2>
      <div role="group" aria-label="Период статистики">
        <button v-for="(label,key) in {today:'Сегодня',month:'30 дней'}" :key="key" :aria-pressed="period===key"
          @click="period=key">{{label}}</button>
      </div>
    </header>
    <div class="columns">
      <div>
        <div v-for="(label,key) in steps" :key="key" class="stage">
          <span>{{label}}</span><div><i :style="{width:100*stats[key]/max+'%'}"/></div><b>{{stats[key]}}</b>
        </div>
        <small>Уникальные участники на каждом этапе за период по UTC. Шаги можно пропускать.</small>
      </div>
      <div>
        <strong>{{percent}}</strong> купили после печати
        <p>{{stats.converted}} из {{stats.printed}} оплатили после пробы за период.</p>
        <p>Поступления <b>{{money(stats.gross)}}</b> · Возвраты <b>{{money(stats.refunded)}}</b></p>
        <p>Сами отменили заказ <b>{{stats.cancelled}}</b></p>
        <p>Ждут оплаты больше суток сейчас <b>{{data.health.waiting}}</b></p>
        <small>Открытие, закрытие и обновление страницы не считаются отменой. Активации из коробки учитываются отдельно.</small>
      </div>
    </div>
    <details>
      <summary>Диагностика · без доступа к содержимому работ</summary>
      <template v-if="data.service">
        <p>Открытые инциденты <b>{{data.service.open_incidents}}</b> · Telegram {{data.service.telegram?'настроен':'отключён'}}</p>
        <p>Свободно на диске {{(100*data.service.free_disk_ratio).toFixed(1)}}% · Копия базы {{data.service.last_backup_day_seconds?new Date(data.service.last_backup_day_seconds*1000).toISOString().slice(0,10):'не подтверждена'}}</p>
      </template>
      <p v-else>Автоматический мониторинг на этом стенде отключён.</p>
      <p>За период столкнулись с ошибкой в браузере {{stats.appError}} · USB в пробе {{stats.usbError}} · USB в студии {{stats.studioUsbError}}</p>
      <p>За 15 минут · сбои сервера {{data.health.internal}} · доставка писем {{data.health.delivery}} · неудачные активации {{data.health.invalidCodes}} · пользователи с ошибкой USB {{data.health.usbErrors}}</p>
      <p>Оплаченные заказы без записи о выдаче Pro <b>{{data.health.missing}}</b></p>
    </details>
  </section>
</template>
<style scoped>
.insights{margin-bottom:16px;font-variant-numeric:tabular-nums}
header{display:flex;gap:12px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:18px}
button{font-size:.86rem;padding:7px 12px;border-radius:7px;color:var(--muted)}
button[aria-pressed=true]{color:var(--accent);background:var(--tint);font-weight:600}
.columns{display:grid;grid-template-columns:1fr 1fr;gap:clamp(20px,5vw,80px);font-size:.9rem}
.stage{display:grid;grid-template-columns: min(52%,180px) 1fr auto;align-items:center;gap:12px;margin-bottom:9px}
.stage div,i{height:7px;border-radius:6px;display:block;background:var(--board)}
i{background:var(--btn)}
strong{font-size:1.7rem;color:var(--accent);margin-right:6px}
p{margin:9px 0}
small{color:var(--muted);font-size:.82rem}
details{border-top:1px solid var(--line);margin-top:16px;padding-top:12px;font-size:.88rem}
summary{cursor:pointer;font-weight:600}
@media(max-width:790px){.columns{grid-template-columns:1fr}}
</style>
