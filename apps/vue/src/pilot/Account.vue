<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref} from 'vue'
import type {Records} from '../data/model'
import {track} from './track'
import {access,notifySession,rememberOwner,transfer} from './session'

const props=defineProps<{handwriting:Records['handwriting'];blocked:boolean}>()
const dialog=ref<HTMLDialogElement>(),email=ref(''),pin=ref(''),voucher=ref('')
const step=ref<'email'|'code'>('email'),issue=ref(''),busy=ref(false)
const session=ref<Awaited<ReturnType<typeof access>>>()
const user=computed(()=>session.value?.user)
const target=new URLSearchParams(location.search).get('account')
async function action(path='session',body?:object){
  if(busy.value)return
  busy.value=true
  issue.value=''
  try{
    const result=await access(path,body)
    if(path==='request'){step.value='code';pin.value='';return}
    if(path==='session'&&target!=='admin'&&result.plans.length)track('plans')
    session.value=result
    const member=result.user
    rememberOwner(member?.id)
    if(path==='logout'||path==='verify'){
      step.value='email'
      email.value=pin.value=voucher.value=''
      notifySession(channel)
    }
    if(path==='redeem')voucher.value=''
    if(target==='admin'&&member){
      if(member.admin)location.assign('/admin/')
      else issue.value='Панель доступна только владельцу.'
    }
  }catch(e){issue.value=e instanceof Error?e.message:'Повторите попытку.'}
  finally{busy.value=false}
}
function open(){
  dialog.value?.showModal()
  void action()
}
const channel=new BroadcastChannel('plottery.session')
function resetSession(){
  session.value=undefined
  email.value=pin.value=voucher.value=''
  step.value='email'
  if(dialog.value?.open)void action()
}
channel.onmessage=resetSession
function restore(event:PageTransitionEvent){if(event.persisted)resetSession()}
onMounted(()=>{
  if(target)open()
  window.addEventListener('pageshow',restore)
})
onUnmounted(()=>{channel.close();window.removeEventListener('pageshow',restore)})
function enter(withHand:boolean){
  if(!user.value?.pro||props.blocked)return
  try{
    if(withHand)transfer(user.value.id,props.handwriting)
    else try{transfer(user.value.id)}catch{ /* No stored transfer without storage. */ }
    location.assign('/pro/')
  }catch{issue.value='Не удалось перенести почерк. Разрешите хранение данных в браузере.'}
}
const price=(amount:number)=>amount.toLocaleString('ru')+' ₽'
const labels={paid:'Подтверждён',pending:'Ждёт сверки',refunded:'Возврат',cancelled:'Отменён'}
</script>

<template>
  <button class="user-button account-button" :disabled="blocked" @click="open">{{user?.pro?'Мой Pro':'Pro и вход'}}</button>
  <Teleport to="body">
    <dialog ref="dialog" class="account" aria-labelledby="account-title">
      <header><h2 id="account-title">{{target==='admin'?'Панель владельца':'Студия Plottery Pro'}}</h2>
        <button class="dismiss" aria-label="Закрыть" @click="dialog?.close()">×</button>
      </header>
      <template v-if="user">
        <p><strong>{{user.email}}</strong> · {{user.pro?'Pro до '+new Date(user.expiresAt!).toLocaleString('ru'):user.expiresAt?'Срок Pro закончился':'Нет активного Pro'}}</p>
        <div class="actions" v-if="user.pro">
          <button class="primary" :disabled="busy||blocked" @click="enter(true)">Новая работа с этим почерком</button>
          <button class="quiet" :disabled="busy||blocked" @click="enter(false)">Открыть студию без переноса</button>
        </div>
        <a href="/archive/">Готовые страницы и резервная копия</a>
      </template>
      <template v-if="target!=='admin'">

        <p v-if="!user?.pro">Пишите своим почерком, добавляйте рисунки и печатайте документы из PDF и Word.</p>
        <p v-if="!user?.pro">Для печати нужен BtWriter и Chrome или Edge на компьютере. Сначала проверьте печать образца.</p>
        <div class="plans">
          <div v-for="plan in session?.plans" :key="plan.days">
            <strong>{{price(plan.amount)}}</strong> за {{plan.days}} дней
            <button v-if="user" class="quiet" :disabled="busy||session?.orders.some(o=>o.days===plan.days&&o.status==='pending')"
              @click="action('orders',{days:plan.days})">Заказать на {{plan.days}} дней</button>
          </div>
        </div>
        <small>Без автопродления. Для новых работ нужна сеть. На этом стенде заказы тестовые, переводить деньги не нужно.</small>
      </template>
      <form v-if="!user&&step==='email'" @submit.prevent="action('request',{email})">
        <label>Электронная почта<input type="email" v-model.trim="email" autocomplete="email" placeholder="name@example.test" required/></label>
        <small>Код для входа или восстановления доступа появится в терминале локального стенда.</small>
        <button class="primary" :disabled="busy">Получить код</button>
      </form>
      <form v-else-if="!user" @submit.prevent="action('verify',{email,code:pin})">
        <label>Код для {{email}}<input type="text" v-model.trim="pin" maxlength="6" pattern="[0-9]{6}" inputmode="numeric" autocomplete="one-time-code" required/></label>
        <button class="primary" :disabled="busy">Войти</button>
        <button type="button" class="quiet" :disabled="busy" @click="step='email';issue=''">Изменить почту или запросить новый код</button>
      </form>
      <template v-else>
        <form @submit.prevent="action('redeem',{code:voucher})">
          <label>Код из коробки<input v-model.trim="voucher" autocomplete="off" required/></label>
          <button class="quiet" :disabled="busy">Активировать код</button>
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
.user-button.account-button{color:var(--accent);white-space:nowrap;width:auto;max-width:none;height:auto}
.account{width:min(94vw,480px);color:var(--text);background:var(--surface);border:0;margin:auto;padding:22px;border-radius:16px;max-height:90dvh;overflow-wrap:anywhere}
.account::backdrop{background:#13213f80}
header,footer,.order{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
h2{font-size:1.2rem}
p,section,.plans,footer{margin:13px 0}
p,small,.order{font-size:.91rem;color:var(--muted)}
.order-id{display:block;font-size:.72rem;margin-bottom:.5rem}
.plans{display:grid;gap:10px;grid-template-columns:1fr 1fr}
.plans>div{background:var(--bg);padding:12px;border-radius:10px}
.plans strong{display:block;font-size:1.18rem}
.plans button{margin-top:8px;width:100%;padding:8px}
form,.actions{display:grid;gap:12px;margin-block:18px}
input{display:block;width:100%;margin-top:5px;padding:10px}
a{color:var(--accent);font-weight:600;font-size:.9rem}
[role=alert]{color:#982a13;background:#fff0eb;padding:10px;border-radius:8px;position:sticky;bottom:0}
@media(max-width:520px){.account-button{padding:7px;font-size:.78rem;max-width:none;width:auto;height:auto}.account{padding:16px}.plans>div{padding:8px}}
</style>
