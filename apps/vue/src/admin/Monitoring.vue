<script setup lang="ts">
import type {Overview} from './model'
defineProps<{data:Overview['insights']}>()
defineEmits<{errors:[];pending:[]}>()
const failures={internal:'Сбои сервера',delivery:'Ошибки доставки кодов',invalidCodes:'Неудачные активации',usbErrors:'Пользователи с ошибкой USB'}
</script>
<template>
  <div class="owner-activity">
    <section class="panel">
      <h2>Что требует проверки</h2>
      <dl>
        <div><dt>Оплачено без выдачи Pro</dt><dd :class="{alert:data.health.missing}">{{data.health.missing}}</dd></div>
        <div><dt>Ждут оплаты больше суток</dt><dd :class="{alert:data.health.waiting}">{{data.health.waiting}}</dd></div>
      </dl>
      <button class="link-btn" @click="$emit('pending')">К ожидающим заказам →</button>
      <h2>За 15 минут</h2>
      <dl>
        <div v-for="(label,key) in failures" :key="key">
          <dt>{{label}}</dt><dd :class="{alert:data.health[key]}">{{data.health[key]}}</dd>
        </div>
      </dl>
      <button class="link-btn" @click="$emit('errors')">Журнал ошибок API →</button>
    </section>
    <section class="panel">
      <h2>Состояние сервиса</h2>
      <template v-if="data.service">
        <ul v-if="data.service.incidents?.length" class="warnings" aria-label="Причины предупреждений">
          <li v-for="incident in data.service.incidents" :key="incident">{{incident}}</li>
        </ul>
        <dl>
          <div><dt>Открытые инциденты</dt><dd :class="{alert:data.service.open_incidents}">{{data.service.open_incidents}}</dd></div>
          <div><dt>Оповещения в Telegram</dt><dd>{{data.service.telegram?'Настроены':'Отключены'}}</dd></div>
          <div><dt>Резервная копия · UTC</dt><dd>{{data.service.last_backup_day_seconds?new Date(data.service.last_backup_day_seconds*1000).toISOString().slice(0,10):'Не подтверждена'}}</dd></div>
          <div><dt>Свободно на диске</dt><dd>{{data.service.free_disk_ratio.toLocaleString('ru',{style:'percent',maximumFractionDigits:1})}}</dd></div>
        </dl>
        <progress aria-label="Свободное место на диске" :value="data.service.free_disk_ratio" max="1"/>
      </template>
      <p v-else class="meta">Автоматический мониторинг на этом стенде отключён.</p>
      <p class="meta">Данные обновляются каждые 30 секунд, пока панель открыта и видна. Содержимое листов, фото и команды плоттера сюда не поступают.</p>
    </section>
  </div>
</template>
<style scoped>
h2:not(:first-child){margin-top:28px}
dl{margin:14px 0 8px}
dl div{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:13px 0;border-top:1px solid var(--line);font-size:.94rem}
dt{color:var(--muted)}
dd{font-weight:700;margin:0;font-variant-numeric:tabular-nums;text-align:right}
.alert{color:var(--pending)}
.warnings{color:var(--pending);background:color-mix(in srgb,var(--pending) 8%,transparent);padding:12px 15px 12px 32px;margin-top:16px;border-radius:10px;font-size:.92rem;line-height:1.55}
progress{display:block;width:100%;height:10px;accent-color:var(--btn)}
.meta{margin-top:18px;line-height:1.6}
</style>
