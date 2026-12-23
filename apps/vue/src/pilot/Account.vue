<script setup lang="ts">
import {computed,nextTick,onMounted,onUnmounted,ref} from 'vue'
import type {Records} from '../data/model'
import Icon from '../components/Icon.vue'
import {loadDraft} from '../sample/draft'
import {track} from './track'
import {access,notifySession,rememberOwner,transfer,type Plan} from './session'

const props=defineProps<{handwriting?:Records['handwriting'];blocked?:boolean;landing?:boolean}>()
const emit=defineEmits<{plans:[plans:Plan[]]}>()
const dialog=ref<HTMLDialogElement>(),email=ref(''),pin=ref(''),voucher=ref('')
const pinInput=ref<HTMLInputElement>(),voucherInput=ref<HTMLInputElement>(),selected=ref<number>()
const activating=ref(false)
const loginOnly=ref(false)
const saved=ref<Records['handwriting']>()
const step=ref<'email'|'code'>('email'),issue=ref(''),busy=ref(false)
const session=ref<Awaited<ReturnType<typeof access>>>()
const user=computed(()=>session.value?.user)
const target=new URLSearchParams(location.search).get('account')
const showPlans=computed(()=>target!=='admin'&&!activating.value&&(!loginOnly.value||!!user.value))
const newHand=computed(()=>props.handwriting??saved.value)
const title=computed(()=>target==='admin'?'Панель владельца':activating.value?'Активация Pro':user.value?'Мой аккаунт':loginOnly.value?'Вход в Plottery':'Студия Plottery Pro')
function focusPin(){
  void nextTick(()=>pinInput.value?.focus())
}
async function action(path='session',body?:object){
  if(busy.value)return
  busy.value=true
  issue.value=''
  try{
    const result=await access(path,body)
    if(path==='request'){step.value='code';pin.value='';focusPin();return}
    session.value=result
    emit('plans',result.plans)
    if(dialog.value?.open&&showPlans.value&&result.plans.length)track('plans')
    const member=result.user
    rememberOwner(member?.id)
    if(path==='logout'||path==='verify'){
      step.value='email'
      email.value=pin.value=voucher.value=''
      notifySession(channel)
    }
    if(path==='redeem'){
      voucher.value=''
      activating.value=false
    }
    if(activating.value&&member)void nextTick(()=>voucherInput.value?.focus())
    else if(member?.pro||path==='verify')dialog.value?.scrollTo(0,0)
    if(target==='admin'&&member&&dialog.value?.open){
      if(member.admin)location.assign('/admin/')
      else issue.value='Панель доступна только владельцу.'
    }
  }catch(e){issue.value=e instanceof Error?e.message:'Повторите попытку.'}
  finally{busy.value=false}
}
function open(days?:number,login=false,activate=false){
  if(props.blocked)return
  activating.value=activate
  loginOnly.value=login
  selected.value=days
  if(!props.handwriting){
    const draft=loadDraft()
    saved.value=draft.restored?draft.handwriting:undefined
  }
  dialog.value?.showModal()
  dialog.value?.scrollTo(0,0)
  void action()
}
defineExpose({open})
const channel=new BroadcastChannel('plottery.session')
function resetSession(){
  session.value=undefined
  email.value=pin.value=voucher.value=''
  step.value='email'
  if(dialog.value?.open||props.landing)void action()
}
channel.onmessage=resetSession
function restore(event:PageTransitionEvent){if(event.persisted)resetSession()}
onMounted(()=>{
  if(target)open(undefined,target==='admin'||target==='archive')
  else if(props.landing)void action()
  window.addEventListener('pageshow',restore)
})
onUnmounted(()=>{channel.close();window.removeEventListener('pageshow',restore)})
function enter(withHand:boolean){
  if(!user.value?.pro||props.blocked||(withHand&&!newHand.value))return
  try{
    if(withHand)transfer(user.value.id,newHand.value)
    else try{transfer(user.value.id)}catch{ /* No stored transfer without storage. */ }
    location.assign('/pro/')
  }catch{issue.value='Не удалось перенести почерк. Разрешите хранение данных в браузере.'}
}
const price=(amount:number)=>amount.toLocaleString('ru')+' ₽'
const labels={paid:'Подтверждён',pending:'Ждёт сверки',refunded:'Возврат',cancelled:'Отменён'}
</script>

<template>
  <button v-if="landing" class="entry" @click="open(undefined,true)"><Icon name="user"/>{{user?'Аккаунт':'Войти'}}</button>
  <button v-else class="user-button account-button" :disabled="blocked" @click="open()">{{user?.pro?'Мой Pro':'Pro и вход'}}</button>
  <Teleport to="body">
    <dialog ref="dialog" class="account" aria-labelledby="account-title">
      <header><h2 id="account-title">{{title}}</h2>
        <button class="dismiss" aria-label="Закрыть" @click="dialog?.close()">×</button>
      </header>
      <template v-if="user">
        <p><strong>{{user.email}}</strong> · {{user.pro?'Pro до '+new Date(user.expiresAt!).toLocaleString('ru'):user.expiresAt?'Срок Pro закончился':'Нет активного Pro'}}</p>
        <div class="actions" v-if="user.pro">
          <button v-if="newHand" :class="landing?'quiet':'primary'" :disabled="busy||blocked" @click="enter(true)">Новая работа с этим почерком</button>
          <button :class="newHand&&!landing?'quiet':'primary'" :disabled="busy||blocked" @click="enter(false)">{{newHand?'Открыть студию без переноса':'Открыть Студию'}}</button>
          <small v-if="newHand">С переносом откроется новый лист. Предыдущая работа останется в «Моих документах».</small>
        </div>
        <a href="/archive/">Готовые страницы и резервная копия</a>
      </template>
      <template v-if="showPlans">
        <p v-if="!user?.pro" class="offer">Перенесите почерк на свой текст, PDF или Word. Соберите конспект под нужное число страниц, добавьте схемы и печатайте на листах или в тетради.</p>
        <p v-if="!user?.pro">До заказа напечатайте образец в Chrome или Edge на компьютере. <a v-if="landing" href="/studio/?sample">Попробовать бесплатно</a></p>
        <h3 v-else>Продлить Pro</h3>
        <div class="plans">
          <div v-for="plan in session?.plans" :key="plan.days" :class="{chosen:plan.days===selected}">
            <strong>{{price(plan.amount)}}</strong> за {{plan.days}} дней
            <button v-if="user" :class="selected===plan.days?'primary':'quiet'" :disabled="busy||session?.orders.some(o=>o.days===plan.days&&o.status==='pending')"
              @click="action('orders',{days:plan.days})">Заказать на {{plan.days}} дней</button>
          </div>
        </div>
        <small>Без автопродления. Для новых работ нужна сеть. Заказы тестовые, деньги не списываются.</small>
      </template>
      <form v-if="!user&&step==='email'" @submit.prevent="action('request',{email})">
        <label>Электронная почта<input type="email" v-model.trim="email" autocomplete="email" placeholder="name@example.test" required/></label>
        <small>{{activating?'Сначала войдите по почте, затем введите код из коробки. ':'Один код для входа или регистрации. '}}Для теста укажите адрес @example.test.</small>
        <button class="primary" :disabled="busy">Получить код</button>
        <button v-if="target!=='admin'&&!activating" type="button" class="code-link" @click="activating=true">У меня код из коробки</button>
      </form>
      <form v-else-if="!user" @submit.prevent="action('verify',{email,code:pin})">
        <label>Код для {{email}}<input ref="pinInput" type="text" v-model.trim="pin" maxlength="6" pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" required/></label>
        <small>Введите шесть цифр из тестовой почты.</small>
        <button class="primary" :disabled="busy">Войти</button>
        <button type="button" class="quiet" :disabled="busy" @click="step='email';issue=''">Изменить почту или запросить новый код</button>
      </form>
      <template v-else>
        <p v-if="session?.orders.some(o=>o.status==='pending')" role="status">Заказ ждёт подтверждения владельца стенда. После сверки нажмите «Обновить». Переводить деньги не нужно.</p>
        <form v-if="target!=='admin'" @submit.prevent="action('redeem',{code:voucher})">
          <label>Код из коробки<input ref="voucherInput" v-model.trim="voucher" autocomplete="off" required/></label>
          <button :class="activating?'primary':'quiet'" :disabled="busy">Активировать код</button>
        </form>
        <section v-if="session?.orders.length">
          <h3>Мои заказы</h3>
          <div class="order" v-for="order in session.orders" :key="order.id">
            <span>{{order.days}} дней · {{price(order.amount)}} · {{labels[order.status]}}<small class="order-id">{{order.id}}</small></span>
            <button v-if="order.status==='pending'" :disabled="busy" class="link-btn" @click="action('cancel',{orderId:order.id})">Отменить</button>
          </div>
        </section>
        <footer><button class="quiet" :disabled="busy" @click="action()">Обновить</button>
          <a v-if="user.admin" href="/admin/">Управление</a>
          <button class="quiet" :disabled="busy" @click="action('logout',{})">Выйти</button></footer>
      </template>
      <p v-if="issue" role="alert">{{issue}}</p>
    </dialog>
  </Teleport>
</template>

<style scoped>
.entry{display:flex;align-items:center;gap:8px;font-size:.93rem;font-weight:650;padding:9px 5px}
.entry:hover{color:var(--accent)}
.code-link{color:var(--accent);font-size:.9rem;font-weight:600}
.user-button.account-button{color:var(--accent);white-space:nowrap;width:auto;max-width:none;height:auto}
.account{width:min(94vw,514px);color:var(--text);background:var(--surface);border:1px solid var(--line);margin:auto;padding:clamp(16px,4vw,28px);border-radius:20px;max-height:90dvh;overflow-wrap:anywhere;overscroll-behavior:contain}
.account::backdrop{background:#13213f80}
header,footer,.order{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
h2{font-size:1.2rem}
p,section,.plans,footer{margin:13px 0}
p,small,.order{font-size:.91rem;color:var(--muted)}
.order-id{display:block;font-size:.72rem;margin-bottom:.5rem}
.plans{display:grid;gap:10px;grid-template-columns:1fr 1fr}
.plans>div{background:var(--bg);padding:12px;border-radius:11px;font-size:.9rem;border:1px solid var(--line)}
.plans .chosen{border-color:var(--accent);background:var(--tint)}
.offer{color:var(--text)}
form{padding-top:16px;border-top:1px solid var(--line)}
small{display:block;font-size:.82rem;line-height:1.55}
[role=status]{background:var(--tint);color:var(--accent);border-radius:10px;padding:12px}
.plans strong{color:var(--accent)}
@media(max-width:490px){.entry .icon{display:none}}
.plans strong{display:block;font-size:1.18rem}
.plans button{margin-top:8px;width:100%;padding:8px}
form,.actions{display:grid;gap:12px;margin-block:18px}
input{display:block;width:100%;margin-top:5px;padding:10px}
a{color:var(--accent);font-weight:600;font-size:.9rem}
[role=alert]{color:#982a13;background:#fff0eb;padding:10px;border-radius:8px;position:sticky;bottom:0}
@media(max-width:520px){.account-button{padding:7px;font-size:.78rem;max-width:none;width:auto;height:auto}.account{padding:16px}.plans>div{padding:8px}}
</style>
