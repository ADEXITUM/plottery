import {onBeforeUnmount,onMounted,provide,ref,watch,type Ref} from 'vue'
import {access,rememberOwner,lastOwner,type User} from './session'

// The host protects delivery. This guard also retires open editors. Never replace
// a running device dialog (including pause) with a subscription prompt.
export function usePilotGuard(member:User|undefined,moving:Ref<boolean>){
  const dialog=ref<HTMLDialogElement>(),reason=ref(''),sameOwner=ref(true),checking=ref(false)
  const offline=ref(false)
  let sequence=0,until=member?.expiresAt??0,timer=0
  let channel:BroadcastChannel|undefined
  function schedule(){
    clearTimeout(timer)
    timer=window.setTimeout(refresh,Math.min(60000,until>Date.now()?until-Date.now()+50:60000))
  }
  async function refresh(){
    if(!member)return true
    const id=++sequence
    checking.value=true
    try{
      const {user}=await access()
      if(sequence!==id)return false
      sameOwner.value=member.id===user?.id
      if(!sameOwner.value){
        if(lastOwner()===member.id)rememberOwner()
        reason.value='Сеанс изменился. Войдите заново, чтобы открыть свои документы.'
        return false
      }
      until=user?.expiresAt??0
      reason.value=user?.pro?'':'Доступ Pro закончился. Работы сохранены на этом устройстве.'
    }catch{
      if(sequence!==id)return false
      reason.value='Нет связи с сервером. Новые задания будут доступны после подключения.'
    }finally{
      if(sequence===id){checking.value=false;schedule()}
    }
    return !reason.value
  }
  function restore(){void refresh()}
  if(member){
    provide('checkPro',refresh)
    watch([reason,moving,dialog],()=>{
      if(!reason.value||moving.value)dialog.value?.close()
      else if(!dialog.value?.open)dialog.value?.showModal()
    },{flush:'post'})
    onMounted(()=>{
      schedule()
      channel=new BroadcastChannel('plottery.session')
      channel.onmessage=restore
      window.addEventListener('focus',restore)
      window.addEventListener('pageshow',restore)
      window.addEventListener('online',restore)
      window.addEventListener('offline',restore)
      navigator.serviceWorker?.register('/archive/sw.js',{scope:'/archive/',updateViaCache:'none'}).then(reg=>{
        const worker=reg.installing??reg.active
        const update=()=>{offline.value=!!reg.active}
        update()
        worker?.addEventListener('statechange',update)
      }).catch(()=>{offline.value=false})
    })
    onBeforeUnmount(()=>{
      ++sequence
      clearTimeout(timer)
      channel?.close()
      for(const type of ['focus','pageshow','online','offline'])window.removeEventListener(type,restore)
    })
  }
  return {dialog,reason,sameOwner,checking,refresh,offline}
}
