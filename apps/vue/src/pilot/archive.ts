import {monitorClient} from './track'
import {createApp} from 'vue'
import {createPinia} from 'pinia'
import {access,lastOwner,rememberOwner} from './session'
import {selectOwner} from './owner'
import {plotter} from '../plotter/controller'
import '../studio.scss'
import '../new-design.scss'
import Archive from './Archive.vue'

document.documentElement.dataset.theme='tide'
monitorClient()
document.title='Готовые страницы · Plottery'
async function start(){
  let id:string|null
  try{
    const {user}=await access()
    rememberOwner(user?.id)
    if(!user)return location.replace('/?account=archive')
    id=user.id
  }catch{
    id=lastOwner()
    if(!id){
      document.getElementById('app')!.textContent='Подключитесь к сети и войдите по почте на этом устройстве.'
      return
    }
  }
  selectOwner(id)
  const channel=new BroadcastChannel('plottery.session')
  function recheck(){
    if(!plotter.value?.busy&&lastOwner()!==id)location.reload()
  }
  channel.onmessage=recheck
  window.addEventListener('pageshow',recheck)
  window.addEventListener('focus',recheck)
  createApp(Archive).use(createPinia()).mount('#app')
}
void start()
