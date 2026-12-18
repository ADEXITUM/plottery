import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,readFileSync,renameSync,statfsSync,writeFileSync,readdirSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {day} from './access/db.mjs'
import {copyLedger} from './access/snapshot.mjs'
import {health,report} from './access/observation.mjs'

const iso=at=>new Date(at).toISOString().slice(0,10)
const labels={
  unavailable:'Проверка доступности не проходит',
  db:'База учёта недоступна',internal:'Ошибки сервера или записи в базу',
  missing:'Оплаченный заказ без записи о выдаче Pro',delivery:'Остановка доставки писем',
  backup:'Нет свежей резервной копии',disk:'Осталось меньше 10% места на диске',
  usb:'Ошибки USB у нескольких пользователей',codes:'Много неудачных активаций',
  conversion:'Доля успешной пробной печати резко снизилась'
}

export function telegram(token,chat,transport=fetch){
  if(!token||!chat)throw Error('Для Telegram нужны токен и получатель.')
  return async text=>{
    const r=await transport('https://api.telegram.org/bot'+token+'/sendMessage',{
      method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
      body:JSON.stringify({chat_id:chat,text}),signal:AbortSignal.timeout(5000)})
    if(!r.ok||!(await r.json()).ok)throw Error('Ошибка доставки уведомления')
  }
}

export function notifier(directory,send,log){
  mkdirSync(directory,{recursive:true})
  const file=join(directory,send?'incidents.json':'local-incidents.json')
  let state={}
  if(existsSync(file)){
    try{
      const saved=JSON.parse(readFileSync(file,'utf8'))
      if(saved&&typeof saved==='object'&&!Array.isArray(saved))state=saved
    }catch{log({kind:'monitor',status:'state-unavailable'})}
  }
  async function deliver(key,next,text){
    if(state[key]===next||(!next&&!state[key]))return
    try{
      if(send)await send('Plottery · '+text)
      else log({kind:'notice',text})
      log({kind:'notification',key,status:send?'sent':'local',value:next})
      state[key]=next
      writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600})
      renameSync(file+'.tmp',file)
    }catch{log({kind:'notification',key,status:'failed'})}
  }
  return {
    async check(values){
      for(const [key,flag] of Object.entries(values)){
        if(!Object.hasOwn(labels,key))continue
        await deliver(key,!!flag,(flag?'Требует внимания · ':'Восстановлено · ')+labels[key])
      }
    },
    daily(date,make){if(state.daily!==date)return deliver('daily',date,date+'\n'+make())},
    active:()=>Object.keys(labels).filter(k=>state[k]===true).length
  }
}

export function summary(db,end){
  const s=report(db,end-day,end)
  const active=db.prepare('SELECT COUNT(DISTINCT userId) n FROM grants WHERE startsAt<? AND endsAt>=? AND revokedAt IS NULL').get(end,end).n
  const errors=db.prepare("SELECT COUNT(*) n FROM events WHERE at>=? AND at<? AND reason IN ('internal','delivery')").get(end-day,end).n
  return ['Посетители · '+s.visit,'Подключили USB · '+s.usb,'Напечатали · '+s.printed,
    'Оплатили · '+s.paid,'После печати · '+s.converted+' из '+s.printed+(s.printed?' ('+(100*s.converted/s.printed).toFixed(1)+'%)':''),
    'За вычетом возвратов · '+(s.gross-s.refunded)+' ₽','Активных Pro · '+active,'Ошибки сервера и почты · '+errors].join('\n')
}

export function alerts(h,today,baseline){
  return {missing:h.missing>0,internal:h.internal>0,delivery:h.delivery>0,usb:h.usbErrors>=3,
    codes:h.invalidCodes>=10,conversion:today.start>=10&&baseline.start>=20&&
      today.printed/today.start<.5*baseline.printed/baseline.start}
}

// Never log paths, headers, cookies, bodies, exception strings or user identifiers.
export function instrument(log){
  let requests=0,failures=0,seconds=0,lastError=0
  return {
    begin(req,res){
      const id=randomUUID(),start=performance.now()
      res.setHeader('X-Request-Id',id)
      const area=['api','pro','admin','archive','healthz'].find(key=>req.url.split(/[/?]/)[1]===key)??'site'
      res.once('finish',()=>{
        const ms=Math.round(performance.now()-start)
        requests++
        seconds+=ms/1000
        if(res.statusCode>=500){failures++;lastError=Date.now()}
        log?.({kind:'http',id,area,status:res.statusCode,ms})
      })
    },
    recentError:()=>Date.now()-lastError<900000,
    metrics:()=>({requests_total:requests,failures_total:failures,request_seconds_total:seconds})
  }
}

export function operations({directory,filename,db,send,log,now=Date.now,http,diskUsage=statfsSync}){
  const backups=join(directory,'backups')
  const notify=notifier(directory,send,log)
  let latest=0,free=0,running,metrics={}
  async function poll(){
    const at=now(),midnight=Math.floor(at/day)*day
    let backup=false,disk=false
    try{
      mkdirSync(backups,{recursive:true})
      const fs=diskUsage(filename)
      free=fs.bavail/fs.blocks
      disk=free<.1
      const name=iso(at)+'.sqlite',file=join(backups,name)
      if(!existsSync(file)){
        const temp=file+'.'+randomUUID()+'.tmp'
        await copyLedger(filename,temp)
        renameSync(temp,file)
        for(const old of readdirSync(backups)){
          if(/^\d{4}-\d\d-\d\d\.sqlite$/.test(old)&&old<iso(at-6*day))unlinkSync(join(backups,old))
        }
      }
      latest=midnight
    }catch{backup=true}
    let flags
    try{
      const h=health(db,at),today=report(db,midnight,midnight+day)
      const baseline=report(db,midnight-7*day,midnight)
      flags=alerts(h,today,baseline)
      if(http.recentError())flags.internal=true
      metrics={...h,visitors_today:today.visit,printed_today:today.printed,paid_today:today.paid}
      if(at>=midnight+6*3600000)await notify.daily(iso(midnight-day),()=>summary(db,midnight))
    }catch{flags={db:true}}
    await notify.check({db:false,...flags,backup,disk})
  }
  return {
    idle:()=>running,
    tick(){return running??=poll().finally(()=>{running=undefined})},
    metrics(){return {...metrics,free_disk_ratio:free,last_backup_day_seconds:latest/1000,open_incidents:notify.active()}}
  }
}
