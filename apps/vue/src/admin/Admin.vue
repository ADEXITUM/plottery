<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef } from 'vue'
import Brand from '../components/Brand.vue'
import Icon from '../components/Icon.vue'
import { notifySession, rememberOwner } from '../pilot/session'
import AdminAction from './AdminAction.vue'
import Insights from './Insights.vue'
import Monitoring from './Monitoring.vue'
import OwnerList from './OwnerList.vue'
import {
  AccessDenied, actions, codeStatus, date, money, orderStatus, request, result,
  type Change, type Overview
} from './model'
import './admin.scss'

const sections = {overview:'Сводка',orders:'Заказы',accounts:'Пользователи',codes:'Коды',partners:'Продавцы',support:'Поддержка',events:'Журнал',health:'Мониторинг'}
type Section = keyof typeof sections
const section = ref<Section>('overview')
const status = ref('')
const search = ref('')
const batchId = ref('')
const overview = shallowRef<Overview>()
const updated = ref('')
const loading = ref(false)
const denied = ref(false)
const warning = ref('')
const notice = ref('')
const change = shallowRef<Change>()
const latestOrders = computed(() => overview.value?.orders.filter(o => o.status === 'pending').slice(0,5))
const attention = computed(() => overview.value?.insights.health.missing || overview.value?.insights.service?.open_incidents)
const accounts = computed(() => new Map(overview.value?.accounts.map(a => [a.id,a.email])))
const batches = computed(() => new Map(overview.value?.batches.map(b => [b.id,b])))
const selected = computed(() => batches.value.get(batchId.value))
const codes = computed(() => (overview.value?.codes ?? []).filter(c => !batchId.value || c.batchId === batchId.value))
const stale = computed(() => !!warning.value || loading.value)

function go(tab:Section, filter='', q='') {
  section.value = tab
  status.value = filter
  search.value = q
  batchId.value = ''
  notice.value = ''
}

function clear() {
  overview.value = undefined
  change.value = undefined
  warning.value = ''
  go('overview')
}

function lock() {
  clear()
  denied.value = true
}

async function refresh() {
  if (denied.value || loading.value) return
  loading.value = true
  try {
    const data = await request<Overview>('admin')
    if (!data.summary) throw new Error()
    if (!denied.value) {
      overview.value = data
      updated.value = new Date().toLocaleTimeString('ru-RU')
      warning.value = ''
    }
  } catch (e) {
    if (e instanceof AccessDenied) lock()
    else warning.value = 'Не удалось обновить данные. Проверьте соединение и повторите запрос.'
  } finally {
    loading.value = false
  }
}

async function logout() {
  loading.value = true
  try {
    await request('access/logout',{})
    rememberOwner()
    notifySession()
    lock()
    location.replace('/')
  } catch (e) {
    if (e instanceof AccessDenied) lock()
    else warning.value = 'Не удалось выйти. Попробуйте ещё раз.'
    loading.value = false
  }
}

function finish(message:string) {
  change.value = undefined
  notice.value = message
  void refresh()
}

async function poll() {
  if (document.hidden || denied.value) return
  if (!change.value) return refresh()
  try {
    const {user} = await request<{user:{admin:boolean}|null}>('access/session')
    if (!user?.admin) lock()
  } catch (e) {
    if (e instanceof AccessDenied) lock()
  }
}

function restore(e:PageTransitionEvent) {
  if (e.persisted) location.reload()
}

let timer:number
const sessions = new BroadcastChannel('plottery.session')
onMounted(() => {
  void refresh()
  sessions.onmessage = poll
  timer = window.setInterval(poll,30000)
  document.addEventListener('visibilitychange',poll)
  window.addEventListener('pagehide',lock)
  window.addEventListener('pageshow',restore)
})
onUnmounted(() => {
  sessions.close()
  clearInterval(timer)
  document.removeEventListener('visibilitychange',poll)
  window.removeEventListener('pagehide',lock)
  window.removeEventListener('pageshow',restore)
})
</script>

<template>
  <div class="owner">
    <header class="topbar">
      <div class="top-inner">
        <a class="brand" href="/" aria-label="Plottery"><Brand/></a>
        <span class="owner-brand">Панель владельца</span>
        <button v-if="overview" class="quiet" :disabled="loading" @click="logout">Выйти</button>
      </div>
    </header>

    <main v-if="denied" class="panel owner-locked">
      <h1>Нужен вход владельца</h1>
      <p>Сеанс завершён или у аккаунта нет доступа к панели.</p>
      <a class="primary" href="/?account=admin">Войти по почте</a>
      <a href="/">На главную</a>
    </main>

    <main v-else>
      <div class="work-head">
        <div class="work-heading">
          <h1>Управление Pro</h1>
          <p>Тестовый стенд · Платежи и возвраты учитываются без движения денег.</p>
        </div>
        <div class="inline">
          <span v-if="updated" class="meta">Обновлено в {{ updated }}</span>
          <button class="quiet" :disabled="loading" @click="refresh">
            <Icon name="refresh"/>{{ loading ? 'Обновляем…' : 'Обновить' }}
          </button>
        </div>
      </div>
      <p v-if="warning" role="alert" class="save-alert">{{ warning }}</p>
      <template v-if="overview">
        <nav class="owner-menu" aria-label="Разделы панели">
          <button v-for="(title,key) in sections" :key="key" :aria-current="section===key ? 'page' : undefined" @click="go(key)">
            {{ title }}
            <span v-if="key==='orders' && overview.summary.pending">{{ overview.summary.pending }}</span>
            <span v-if="key==='health' && attention" aria-label="Есть инциденты">!</span>
          </button>
        </nav>
        <div v-if="notice" class="owner-notice" role="status">
          <span>{{ notice }}</span>
          <button class="dismiss" aria-label="Закрыть сообщение" @click="notice=''">×</button>
        </div>
        <template v-if="section==='overview'">
          <div class="owner-metrics">
            <button class="panel" @click="go('accounts','active')">
              <span><Icon name="user"/>Активный Pro</span>
              <strong>{{ overview.summary.active }}</strong>
              <small>Всего аккаунтов {{ overview.summary.accounts }}</small>
            </button>
            <button class="panel" @click="go('orders','paid')">
              <span><Icon name="clipboard"/>Поступления</span>
              <strong>{{ money(overview.summary.net) }}</strong>
              <small>За вычетом {{ money(overview.summary.refunded) }} возвратов</small>
            </button>
            <button class="panel" @click="go('codes','available')">
              <span><Icon name="table"/>Свободные коды</span>
              <strong>{{ overview.summary.available }}</strong>
              <small>Активировано {{ overview.summary.redeemed }}</small>
            </button>
            <button class="panel" @click="go('events','failed')">
              <span><Icon name="clock"/>Ошибки API за сутки</span>
              <strong :class="{'owner-failure':overview.summary.errors}">{{ overview.summary.errors }}</strong>
              <small>Все неуспешные запросы · журнал</small>
            </button>
          </div>
          <Insights :data="overview.insights" @pending="go('orders','pending')" @health="go('health')"/>
          <div class="owner-activity">
            <section class="panel">
              <div class="owner-bar">
                <h2>Ждут сверки <span class="meta">{{ overview.summary.pending }}</span></h2>
                <button class="link-btn" @click="go('orders','pending')">К сверке<Icon name="next"/></button>
              </div>
              <article class="owner-row" v-for="order in latestOrders" :key="order.id">
                <div>
                  <strong>{{ order.email }}</strong>
                  <small>{{ date(order.createdAt) }} · {{ order.days }} дней · {{ money(order.amount) }}</small>
                </div>
                <button class="link-btn" :disabled="stale" @click="change={kind:'confirm',order}">Сверить</button>
              </article>
              <p v-if="!overview.summary.pending" class="owner-empty">Все заказы обработаны.</p>
              <button class="owner-link" @click="go('orders')">Все заказы · Подтверждено {{ overview.summary.paid }}</button>
            </section>
            <section class="panel">
              <div class="owner-bar">
                <h2>Последние события</h2>
                <button class="link-btn" @click="go('events')">В журнал<Icon name="next"/></button>
              </div>
              <article class="owner-row" v-for="event in overview.events.slice(0,5)" :key="event.id">
                <div>
                  <strong>{{ actions[event.action] || event.action }}</strong>
                  <small>{{ date(event.at) }} {{ event.actorId ? '· '+(accounts.get(event.actorId) ?? event.actorId) : '' }}</small>
                </div>
                <span class="owner-state" :data-state="event.ok ? 'success' : 'failed'">{{ result(event) }}</span>
              </article>
              <p v-if="!overview.events.length" class="owner-empty">Событий пока нет.</p>
            </section>
          </div>
        </template>

        <OwnerList v-if="section==='orders'" title="Заказы" :rows="overview.orders" :initial="status" :initial-search="search"
          :states="orderStatus" :state="o=>o.status" placeholder="Почта, заказ, операция"
          :search="o=>[o.email,o.id,o.reference].join(' ')" :email="o=>o.email">
          <template #default="{row:order}">
            <div class="owner-main">
              <strong>{{ order.email }}</strong>
              <small>Заказ {{ order.id }}</small>
              <small>{{ date(order.createdAt) }}</small>
              <small v-if="order.reference">Операция {{ order.reference }}</small>
            </div>
            <div>
              <strong>{{ money(order.amount) }}</strong>
              <small>Pro на {{ order.days }} дней</small>
            </div>
            <div>
              <span class="owner-state" :data-state="order.status">{{ orderStatus[order.status] }}</span>
              <small v-if="order.refundedAt">{{ date(order.refundedAt) }}</small>
              <small v-else-if="order.paidAt">{{ date(order.paidAt) }}</small>
            </div>
            <div class="inline owner-buttons">
              <template v-if="order.status==='pending'">
                <button class="link-btn" :disabled="stale" @click="change={kind:'confirm',order}">Сверить</button>
                <button class="danger-btn" :disabled="stale" @click="change={kind:'cancel',order}">Отменить</button>
              </template>
              <button v-if="order.status==='paid'" class="danger-btn" :disabled="stale" @click="change={kind:'refund',order}">Возврат</button>
              <button class="link-btn" @click="go('accounts','',order.email)">Профиль</button>
            </div>
          </template>
        </OwnerList>

        <OwnerList v-if="section==='accounts'" title="Пользователи" :rows="overview.accounts" :initial="status" :initial-search="search"
          :states="{active:'Активный Pro',free:'Без Pro'}" :state="a=>a.pro ? 'active':'free'"
          placeholder="Почта или ID аккаунта" :search="a=>a.email+' '+a.id" :email="a=>a.email">
          <template #default="{row:account}">
            <div class="owner-main">
              <strong>{{ account.email }}</strong>
              <small>{{ account.admin ? 'Владелец · ' : '' }}Регистрация {{ date(account.createdAt) }}</small>
              <small>ID {{ account.id }}</small>
            </div>
            <div>
              <span class="owner-state" :data-state="account.pro ? 'success' : ''">{{ account.pro ? 'Активный Pro' : 'Без Pro' }}</span>
              <small v-if="account.expiresAt">{{ account.pro ? 'До' : 'Завершён' }} {{ date(account.expiresAt) }}</small>
            </div>
            <div class="inline owner-buttons">
              <button class="link-btn" @click="go('orders','',account.email)">Заказы</button>
              <button class="link-btn" :disabled="stale" @click="change={kind:'extend',account}">{{ account.pro ? 'Продлить Pro' : 'Выдать Pro' }}</button>
              <button v-if="account.pro" class="danger-btn" :disabled="stale" @click="change={kind:'terminate',account}">Завершить Pro</button>
            </div>
          </template>
        </OwnerList>

        <OwnerList v-if="section==='codes'" title="Коды" :rows="codes" :initial="status"
          :states="codeStatus" :state="c=>c.status" placeholder="Партия, почта, конец кода"
          :search="c=>[c.hint,c.id,batches.get(c.batchId)?.label,accounts.get(c.userId || '')].join(' ')">
          <template #action>
            <button class="primary" :disabled="stale" @click="change={kind:'batch'}"><Icon name="insert"/>Выпустить партию</button>
          </template>
          <template #filters>
            <select aria-label="Партия" v-model="batchId">
              <option value="">Все партии</option>
              <option v-for="batch in overview.batches" :key="batch.id" :value="batch.id">{{ batch.label }} · {{ date(batch.createdAt) }}</option>
            </select>
          </template>
          <template #info>
            <div v-if="selected" class="owner-batch">
              <strong>{{ selected.label }} · {{ selected.days }} дней · {{ selected.count }} шт.</strong>
              <p>Свободно {{ selected.available }} · Активировано {{ selected.redeemed }} · Отозвано {{ selected.revoked }}</p>
            </div>
          </template>
          <template #default="{row:code}">
            <div class="owner-main">
              <strong>•••• {{ code.hint }} · {{ batches.get(code.batchId)?.label }}</strong>
              <small>Pro на {{ batches.get(code.batchId)?.days }} дней · ID {{ code.id }}</small>
            </div>
            <div>
              <span class="owner-state" :data-state="code.status">{{ codeStatus[code.status] }}</span>
              <small v-if="code.userId">{{ accounts.get(code.userId) }}</small>
              <small v-if="code.redeemedAt">{{ date(code.redeemedAt) }}</small>
            </div>
            <button class="danger-btn" v-if="code.status==='available'" :disabled="stale"
              @click="change={kind:'revoke',code,batch:batches.get(code.batchId)!}">Отозвать</button>
          </template>
        </OwnerList>

        <section v-if="section==='support'" class="panel">
          <h2>Вопросы о совместимости</h2>
          <p v-if="!overview.support.length">Обращений пока нет.</p>
          <div v-for="ticket in overview.support" :key="ticket.id" class="lead">
            <strong>{{ticket.model}}</strong>
            <span>{{ticket.message}}</span>
            <small>{{ticket.email}} · {{date(ticket.createdAt)}}</small>
          </div>
        </section>
        <section v-if="section==='partners'" class="panel">
          <div class="inline"><h2>Заявки продавцов</h2><button class="quiet" @click="go('codes')">Партии кодов →</button></div>
          <p class="meta">До выпуска кодов сверьте ревизию, рабочую область и результаты пробы с продавцом. Контакты из формы не подтверждены.</p>
          <p v-if="!overview.partners.length">Заявок пока нет.</p>
          <div v-for="lead in overview.partners" :key="lead.email+' '+lead.model" class="lead">
            <strong>{{lead.model}} · {{lead.quantity}} шт.</strong>
            <span>{{lead.email}} · {{lead.language.toUpperCase()}}</span>
            <small>{{date(lead.createdAt)}}</small>
          </div>
        </section>
        <Monitoring v-if="section==='health'" :data="overview.insights" @errors="go('events','failed')" @pending="go('orders','pending')"/>
        <OwnerList v-if="section==='events'" title="Журнал" :rows="overview.events" :initial="status"
          :states="{ok:'Успешные',failed:'Ошибки'}" :state="e=>e.ok ? 'ok':'failed'" placeholder="Действие, почта, ID, причина"
          :search="e=>[e.id,actions[e.action],e.actorId,accounts.get(e.actorId||''),e.targetId,accounts.get(e.targetId||''),result(e)].join(' ')">
          <template #info><p class="meta">До 200 последних событий. Время показано в вашем часовом поясе.</p></template>
          <template #default="{row:event}">
            <div class="owner-main">
              <strong>{{ actions[event.action] || event.action }}</strong>
              <small>{{ date(event.at) }} {{ event.actorId ? '· '+(accounts.get(event.actorId) ?? event.actorId) : '' }}</small>
              <small>Запрос · {{event.id}}</small>
              <small v-if="event.targetId">Объект · {{ accounts.get(event.targetId) ?? event.targetId }}</small>
            </div>
            <span class="owner-state" :data-state="event.ok ? 'success' : 'failed'">{{ result(event) }}</span>
          </template>
        </OwnerList>

        <AdminAction v-if="change" :change="change" @close="change=undefined" @denied="lock" @changed="finish"
          @uncertain="finish('Не удалось получить ответ. Перед повтором проверьте состояние и журнал. Если список партии утерян, отзовите её свободные коды.')"/>
      </template>
    </main>
  </div>
</template>
