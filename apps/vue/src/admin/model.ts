export interface Account {
  id:string
  email:string
  admin:boolean
  pro:boolean
  createdAt:number
  expiresAt:number|null
}

export interface Order {
  id:string
  userId:string
  email:string
  days:number
  amount:number
  currency:string
  status:keyof typeof orderStatus
  createdAt:number
  paidAt:number|null
  refundedAt:number|null
  reference:string|null
}

export interface Batch {
  id:string
  label:string
  days:number
  createdAt:number
  count:number
  available:number
  revoked:number
  redeemed:number
}

export interface Code {
  id:string
  batchId:string
  hint:string
  status:keyof typeof codeStatus
  userId:string|null
  redeemedAt:number|null
}

export interface Event {
  id:string
  at:number
  action:string
  actorId:string|null
  targetId:string|null
  ok:boolean
  reason:string|null
}

export type Period=Record<'visit'|'studio'|'style'|'photo'|'usb'|'start'|'printed'|'satisfied'|'retry'|'plans'|'ordered'|'paid'|'renewed'|'converted'|'cancelled'|'usbError'|'studioUsbError'|'appError'|'gross'|'refunded',number>
export interface Daily {at:number;studio:number;printed:number;paid:number}
export interface Overview {
  support:{id:number;email:string;model:string;message:string;createdAt:number}[]
  partners:{email:string;model:string;quantity:number;language:string;createdAt:number}[]
  insights:{
    service:{last_backup_day_seconds:number;free_disk_ratio:number;open_incidents:number;incidents:string[];telegram:boolean}|null
    today:Period;month:Period;daily:Daily[]
    health:Record<'delivery'|'internal'|'invalidCodes'|'waiting'|'missing'|'usbErrors',number>
  }
  summary:Record<'accounts'|'active'|'pending'|'paid'|'refunded'|'net'|'redeemed'|'available'|'errors',number>
  accounts:Account[]
  orders:Order[]
  batches:Batch[]
  codes:Code[]
  events:Event[]
}

export type Change =
  | {kind:'confirm'|'cancel'|'refund',order:Order}
  | {kind:'extend'|'terminate',account:Account}
  | {kind:'batch'}
  | {kind:'revoke',code:Code,batch:Batch}

export const orderStatus = {pending:'Ждёт сверки',paid:'Подтверждён',refunded:'Возврат',cancelled:'Отменён'}
export const codeStatus = {available:'Свободен',redeemed:'Активирован',revoked:'Отозван'}
export const actions:Record<string,string> = {
  support:'Запрос поддержки',partner:'Заявка продавца',observe:'Измерение этапа',request:'Запрос кода входа',verify:'Вход по почте',logout:'Выход',orders:'Создание заказа',
  cancel:'Отмена заказа',redeem:'Активация кода',confirm:'Подтверждение заказа',refund:'Возврат',
  batch:'Выпуск партии',revoke:'Отзыв кода',extend:'Выдача Pro',terminate:'Завершение Pro',
  admin:'Доступ к панели',pro:'Проверка Pro'
}
const reasons:Record<string,string> = {
  denied:'Нет доступа',invalid:'Ошибка в данных',limit:'Превышен лимит',conflict:'Конфликт данных',
  internal:'Ошибка сервера',delivery:'Ошибка доставки',missing:'Не найдено',expired:'Срок истёк'
}
export const result = (event:Event) => event.ok ? 'Успешно' : reasons[event.reason ?? ''] ?? 'Отказ'

const dates = new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short'})
const rubles = new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0})
export const date = (ms:number) => dates.format(ms)
export const money = (amount:number) => rubles.format(amount)

export class AccessDenied extends Error {}
export class InvalidChange extends Error {}

// Не повторять POST автоматически. При потере ответа сначала сверить состояние.
export async function request<T>(path:string, body?:object):Promise<T> {
  const response = await fetch('/api/'+path, {
    cache:'no-store', signal:AbortSignal.timeout(15000),
    ...body && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}
  })
  if (response.status === 401 || response.status === 403) throw new AccessDenied()
  if (response.status >= 500) throw new Error()
  const data = await response.json()
  if (!response.ok) throw new InvalidChange(data.error || 'Сервер отклонил действие')
  return data
}
