import {randomBytes,randomUUID} from 'node:crypto'
import {throttle} from './auth.mjs'
import {Fault,audit,day,fields,hash,transaction,uuid,valid} from './db.mjs'

export const plans=[
  {days:30,amount:390,currency:'RUB'},
  {days:150,amount:1190,currency:'RUB'}
]
function plan(days){
  const selected=plans.find(p=>p.days===days)
  valid(selected,'Выберите действующий тариф.')
  return selected
}
function found(row){
  if(!row)throw new Fault(404,'missing','Запись не найдена.')
  return row
}
function check(ok,message='Для этой записи действие недоступно. Обновите данные.'){
  if(!ok)throw new Fault(409,'conflict',message)
}

export function expiration(db,userId){
  return db.prepare('SELECT MAX(endsAt) AS end FROM grants WHERE userId=? AND revokedAt IS NULL').get(userId).end
}

function grant(db,at,userId,source,key,days){
  const id=source+':'+key
  const previous=db.prepare('SELECT userId,days FROM grants WHERE id=?').get(id)
  if(previous){
    check(previous.userId===userId && previous.days===days)
    return
  }
  const start=Math.max(at,expiration(db,userId)??at)
  db.prepare('INSERT INTO grants VALUES(?,?,?,?,?,?,NULL)').run(id,userId,source,days,start,start+days*day)
}

function refund(db,at,order){
  if(order.status==='refunded')return
  check(order.status==='paid')
  const id='payment:'+order.id
  const credit=found(db.prepare('SELECT startsAt,endsAt,revokedAt FROM grants WHERE id=?').get(id))
  db.prepare("UPDATE orders SET status='refunded',refundedAt=? WHERE id=?").run(at,order.id)
  // Collapse only the unused part of the refunded interval. Later purchases
  // and manual extensions keep their duration, including queued ones.
  const left=credit.endsAt-Math.max(at,credit.startsAt)
  if(credit.revokedAt!==null || left<=0)return
  db.prepare('UPDATE grants SET revokedAt=? WHERE id=?').run(at,id)
  db.prepare(`
    UPDATE grants SET startsAt=startsAt-?,endsAt=endsAt-?
    WHERE userId=? AND revokedAt IS NULL AND startsAt>=?
  `).run(left,left,order.userId,credit.endsAt)
}

function confirm(db,at,order,{amount,currency,reference}){
  valid(typeof reference==='string' && /^[a-zA-Z0-9._:-]{4,80}$/.test(reference),
    'Введите номер операции длиной от 4 до 80 знаков.')
  valid(amount===order.amount && currency===order.currency,'Сумма или валюта не совпадает с заказом.')
  if(order.status==='paid' && order.reference===reference)return
  check(order.status==='pending')
  check(!db.prepare('SELECT 1 FROM orders WHERE reference=?').get(reference),
    'Операция уже привязана к другому заказу.')
  db.prepare("UPDATE orders SET status='paid',paidAt=?,reference=? WHERE id=?").run(at,reference,order.id)
  grant(db,at,order.userId,'payment',order.id,order.days)
}

function batch(db,at,body){
  fields(body,'label','days','count','requestId')
  const {days,count}=body
  const id=uuid(body.requestId)
  plan(days)
  valid(Number.isInteger(count) && count>=1 && count<=100,'Допустимо от 1 до 100 кодов.')
  valid(typeof body.label==='string')
  const label=body.label.trim()
  valid(/^[\p{L}\p{N} ._()-]{1,64}$/u.test(label),'Проверьте название партии.')
  const previous=db.prepare('SELECT label,days,count FROM batches WHERE id=?').get(id)
  if(previous){
    check(previous.label===label && previous.days===days && previous.count===count)
    return {batchId:id,codes:[],duplicate:true}
  }
  db.prepare('INSERT INTO batches VALUES(?,?,?,?,?)').run(id,label,days,at,count)
  const insert=db.prepare("INSERT INTO codes VALUES(?,?,?,?,'available',NULL,NULL)")
  const codes=[]
  for(let i=0;i<count;i++){
    const raw=randomBytes(12).toString('hex').toUpperCase()
    insert.run(randomUUID(),id,hash(raw),raw.slice(-4))
    codes.push('PLT-'+raw.match(/.{4}/g).join('-'))
  }
  return {batchId:id,codes}
}

function redeem(db,at,userId,body){
  fields(body,'code')
  valid(typeof body.code==='string')
  const value=body.code.toUpperCase().replace(/[\s-]/g,'')
  valid(/^PLT[A-F0-9]{24}$/.test(value),'Проверьте формат кода активации.')
  const row=db.prepare(`
    SELECT c.id,c.status,c.userId,b.days FROM codes c JOIN batches b ON b.id=c.batchId WHERE c.digest=?
  `).get(hash(value.slice(3)))
  if(row?.status==='redeemed' && row.userId===userId)return row.id
  check(row?.status==='available','Код не найден, отозван или уже использован.')
  db.prepare("UPDATE codes SET status='redeemed',userId=?,redeemedAt=? WHERE id=?").run(userId,at,row.id)
  grant(db,at,userId,'activation',row.id,row.days)
  return row.id
}

// The HTTP router authorizes admin actions. A personal cancellation is further
// restricted by the order's owner, even for a caller who happens to be admin.
export function mutate(db,at,actorId,adminRoute,action,body){
  if(action==='redeem')throttle(db,'redeem:'+actorId,at,12)
  return transaction(db,()=>{
    const done=(targetId,result={})=>{
      audit(db,at,action,actorId,targetId)
      return {ok:true,...result}
    }
    switch(action){
      case 'orders':{
        fields(body,'days')
        const {days,amount,currency}=plan(body.days)
        const pending=db.prepare("SELECT id FROM orders WHERE userId=? AND days=? AND status='pending'").get(actorId,days)
        if(pending)return {ok:true}
        const id=randomUUID()
        db.prepare("INSERT INTO orders VALUES(?,?,?,?,?,'pending',?,NULL,NULL,NULL)").run(id,actorId,days,amount,currency,at)
        return done(id)
      }
      case 'cancel':
      case 'confirm':
      case 'refund':{
        if(action==='confirm')fields(body,'orderId','amount','currency','reference')
        else fields(body,'orderId')
        const order=found(db.prepare('SELECT * FROM orders WHERE id=?').get(uuid(body.orderId)))
        if(!adminRoute && order.userId!==actorId)found(null)
        if(action==='confirm')confirm(db,at,order,body)
        if(action==='refund')refund(db,at,order)
        if(action==='cancel' && order.status==='cancelled')return {ok:true}
        if(action==='cancel'){
          check(order.status==='pending')
          db.prepare("UPDATE orders SET status='cancelled' WHERE id=?").run(order.id)
        }
        return done(order.id)
      }
      case 'batch':{
        const result=batch(db,at,body)
        return done(result.batchId,result)
      }
      case 'redeem':return done(redeem(db,at,actorId,body))
      case 'revoke':{
        fields(body,'codeId')
        const id=uuid(body.codeId)
        const code=found(db.prepare('SELECT status FROM codes WHERE id=?').get(id))
        check(code.status!=='redeemed','Код уже использован.')
        db.prepare("UPDATE codes SET status='revoked' WHERE id=?").run(id)
        return done(id)
      }
      case 'extend':
      case 'terminate':{
        if(action==='extend')fields(body,'userId','days','requestId')
        else fields(body,'userId')
        const userId=uuid(body.userId)
        found(db.prepare('SELECT 1 FROM accounts WHERE id=?').get(userId))
        if(action==='extend')grant(db,at,userId,'manual',uuid(body.requestId),plan(body.days).days)
        else db.prepare('UPDATE grants SET revokedAt=? WHERE userId=? AND endsAt>? AND revokedAt IS NULL')
          .run(at,userId,at)
        return done(userId)
      }
      default:throw new Fault(404,'missing','Неизвестное действие.')
    }
  })
}
