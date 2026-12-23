import {existsSync,mkdirSync,readFileSync,renameSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
const labels={unavailable:'Проверка доступности не проходит'}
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
  }
}
