import {readFileSync} from 'node:fs'
import {notifier,telegram} from './operations.mjs'

// Run on an independent host. Require consecutive failures before declaring an outage.
export function probe(origin,notify,transport=fetch){
  const url=new URL('/healthz',origin)
  if(url.protocol!=='https:'&&url.hostname!=='127.0.0.1')throw Error('Нужен адрес HTTPS.')
  let failures=0
  return async()=>{
    try{
      const r=await transport(url,{redirect:'error',signal:AbortSignal.timeout(8000)})
      if(!r.ok||(await r.json()).ok!==true)throw Error()
      failures=0
    }catch{failures++}
    if(!failures||failures>=3)await notify.check({unavailable:failures>=3})
  }
}
if(import.meta.main){
  const {PLOTTERY_ORIGIN:origin,PLOTTERY_PROBE_STATE:directory}=process.env
  if(!origin||!directory)throw Error('Укажите PLOTTERY_ORIGIN и PLOTTERY_PROBE_STATE.')
  const secret=name=>readFileSync('/run/secrets/'+name,'utf8').trim()
  const send=process.env.PLOTTERY_TELEGRAM==='1'?telegram(secret('tg_token'),secret('tg_chat')):undefined
  const check=probe(origin,notifier(directory,send,row=>console.log(JSON.stringify(row))))
  await check()
  setInterval(check,30000)
}
