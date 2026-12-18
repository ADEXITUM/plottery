<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '../components/Icon.vue'
import { AccessDenied, date, InvalidChange, money, request, type Change } from './model'

const props = defineProps<{change:Change}>()
const emit = defineEmits<{close:[], denied:[], changed:[notice:string], uncertain:[]}>()
const dialog = ref<HTMLDialogElement>()
const busy = ref(false)
const error = ref('')
const amount = ref<number>()
const currency = ref('')
const reference = ref('')
const label = ref('')
const count = ref(1)
const days = ref(30)
const requestId = crypto.randomUUID()
const issued = ref<string[]>()
const saved = ref(false)
const title = computed(() => ({
  confirm:'Подтвердить заказ',cancel:'Отменить заказ',refund:'Отметить возврат',
  extend: 'account' in props.change && props.change.account.pro ? 'Продлить Pro' : 'Выдать Pro',
  terminate:'Завершить Pro',batch:'Выпустить партию',revoke:'Отозвать код'
}[props.change.kind]))

function payload() {
  const change = props.change
  switch (change.kind) {
    case 'confirm':
      if (amount.value !== change.order.amount || currency.value !== change.order.currency) {
        throw new InvalidChange('Сумма или валюта не совпадает с заказом.')
      }
      if (!/^[a-zA-Z0-9._:-]{4,80}$/.test(reference.value)) {
        throw new InvalidChange('Проверьте номер операции. Допустимы латинские буквы, цифры и знаки . _ : -')
      }
      return {orderId:change.order.id,amount:amount.value,currency:currency.value,reference:reference.value}
    case 'cancel':
    case 'refund': return {orderId:change.order.id}
    case 'extend': return {userId:change.account.id,days:days.value,requestId}
    case 'terminate': return {userId:change.account.id}
    case 'batch':
      if (!/^[\p{L}\p{N} ._()-]{1,64}$/u.test(label.value)) {
        throw new InvalidChange('Введите название из букв, цифр, пробелов и знаков . _ ( ) -')
      }
      return {label:label.value,count:count.value,days:days.value,requestId}
    case 'revoke': return {codeId:change.code.id}
  }
}

async function submit() {
  if (busy.value || issued.value) return
  error.value = ''
  busy.value = true
  try {
    const {kind} = props.change
    const response = await request<{ok:true,codes?:string[],duplicate?:boolean}>('admin/'+kind,payload())
    if (!response.ok) throw new Error()
    if (kind === 'batch') {
      if (response.duplicate) {
        emit('changed','Партия уже выпущена. Полные коды недоступны. Отзовите свободные коды, если список утерян.')
      } else {
        if (!response.codes?.length) throw new Error()
        issued.value = response.codes
      }
    } else {
      emit('changed', {
        confirm:'Заказ подтверждён. Срок Pro начислен.',cancel:'Заказ отменён.',refund:'Возврат учтён.',
        extend:'Срок Pro начислен.',terminate:'Доступ Pro завершён.',revoke:'Код отозван.'
      }[kind])
    }
  } catch (e) {
    if (e instanceof AccessDenied) emit('denied')
    else if (e instanceof InvalidChange) error.value = e.message
    else emit('uncertain')
  } finally {
    busy.value = false
  }
}

function download() {
  if (!issued.value) return
  const link = document.createElement('a')
  link.download = 'plottery-'+label.value+'.txt'
  link.href = URL.createObjectURL(new Blob([issued.value.join('\r\n')+'\r\n'],{type:'text/plain'}))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href),1000)
}

function close() {
  if (busy.value) return
  if (!issued.value) emit('close')
  else if (saved.value) emit('changed','Партия выпущена. В списке видны только последние четыре знака кодов.')
}

onMounted(() => dialog.value?.showModal())
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <dialog ref="dialog" class="owner-dialog" aria-labelledby="change-title" @cancel.prevent="close">
    <section v-if="issued">
      <h2 id="change-title">Коды готовы</h2>
      <p>{{ label }} · {{ issued.length }} шт. · Pro на {{ days }} дней</p>
      <p>Сохраните список сейчас и храните его в закрытом месте. После закрытия полные коды станут недоступны.</p>
      <textarea aria-label="Коды партии" readonly :value="issued.join('\n')" rows="5" spellcheck="false" />
      <button class="quiet" @click="download"><Icon name="download"/>Скачать TXT</button>
      <label class="inline"><input type="checkbox" v-model="saved">Список сохранён</label>
      <button class="primary" :disabled="!saved" @click="close">Готово</button>
    </section>

    <form v-else @submit.prevent="submit" autocomplete="off">
      <h2 id="change-title">{{ title }}</h2>
      <div class="owner-context" v-if="'order' in change">
        <strong>{{ change.order.email }}</strong>
        <span>Pro на {{ change.order.days }} дней · {{ money(change.order.amount) }} ({{ change.order.currency }})</span>
        <span class="meta">Заказ {{ change.order.id }}</span>
        <span v-if="change.order.reference" class="meta">Операция {{ change.order.reference }}</span>
      </div>
      <div class="owner-context" v-else-if="'account' in change">
        <strong>{{ change.account.email }}</strong>
        <span>{{ change.account.pro && change.account.expiresAt ? 'Pro до '+date(change.account.expiresAt) : 'Без Pro' }}</span>
      </div>

      <template v-if="change.kind==='confirm'">
        <p>Сверьте тестовую операцию. После подтверждения покупатель получит Pro. Списания денег не будет.</p>
        <div class="owner-pair">
          <label class="field">Сумма операции
            <input v-model.number="amount" required type="number" min="1" inputmode="numeric">
          </label>
          <label class="field">Валюта
            <select v-model="currency" required>
              <option disabled value="">Выбрать</option>
              <option>RUB</option>
            </select>
          </label>
        </div>
        <label class="field">Номер операции
          <input v-model.trim="reference" required minlength="4" maxlength="80" spellcheck="false" placeholder="От 4 до 80 знаков">
        </label>
        <small class="muted">Укажите уникальный тестовый номер без реквизитов и личных данных.</small>
      </template>
      <p v-else-if="change.kind==='cancel'">Подтвердить этот заказ после отмены будет нельзя. Покупатель сможет создать новый.</p>
      <p v-else-if="change.kind==='refund'">Будет списан только неиспользованный срок этого заказа. Стенд фиксирует полный возврат и не переводит деньги покупателю.</p>
      <p v-else-if="change.kind==='extend'">Срок добавится к действующему Pro. Если доступа сейчас нет, срок начнётся сразу. Заказ не создаётся.</p>
      <p v-else-if="change.kind==='terminate'">Весь оставшийся срок Pro будет аннулирован, включая активации кодов и ручные продления. Заказы сохранятся. Возврат не оформляется.</p>
      <template v-else-if="change.kind==='batch'">
        <p>Список кодов можно будет скачать один раз, сразу после выпуска партии.</p>
        <label class="field">Название партии<input v-model.trim="label" required maxlength="64" placeholder="Например, Поставка 01"></label>
        <label class="field">Число кодов<input type="number" v-model.number="count" required min="1" max="100" inputmode="numeric"></label>
      </template>
      <p v-else-if="change.kind==='revoke'">Код <strong>•••• {{ change.code.hint }}</strong> из партии «{{ change.batch.label }}» больше нельзя будет активировать.<br><small class="muted">ID {{ change.code.id }}</small></p>

      <label class="field" v-if="change.kind==='extend' || change.kind==='batch'">Срок Pro
        <select v-model="days">
          <option :value="30">30 дней</option>
          <option :value="150">150 дней</option>
        </select>
      </label>
      <p v-if="error" role="alert">{{ error }}</p>
      <div class="inline">
        <button type="button" class="quiet" :disabled="busy" @click="close">Назад</button>
        <button type="submit" :class="['cancel','refund','terminate','revoke'].includes(change.kind) ? 'danger-btn' : 'primary'" :disabled="busy">
          {{ busy ? 'Сохраняем…' : title }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style lang="scss" scoped>
dialog.owner-dialog {
  width:min(460px,calc(100% - 28px));max-width:none;max-height:90dvh;
  padding:clamp(15px,4vw,24px);color:var(--text);border:1px solid var(--line);border-radius:18px;
  overflow-wrap:anywhere;background:var(--surface);
  &::backdrop { background:#0b1a3e80 }
  form,section {display:grid;grid-template-columns:minmax(0,1fr);gap:16px;font-size:.94rem}
  .field {margin:0;select {height:44px}}
  .owner-context {display:grid;gap:4px;background:var(--bg);border-radius:10px;padding:12px}
  .owner-pair {display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .inline {justify-content:flex-end}
  label.inline {justify-content:flex-start}
  .danger-btn {background:var(--danger);color:var(--surface);border-radius:22px;padding:11px 18px;font-size:.91rem}
  [role=alert] {color:var(--danger)}
  textarea {width:100%;padding:9px;font: .84rem/1.7 Consolas,monospace;resize:vertical;overflow-wrap:anywhere}
}
</style>
