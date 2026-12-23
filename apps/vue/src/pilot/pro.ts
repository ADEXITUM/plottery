import {monitorClient} from './track'
import {createApp} from 'vue'
import {createPinia} from 'pinia'
import {access,rememberOwner,transferred} from './session'
import {selectOwner} from './owner'
import '../studio.scss'
import '../new-design.scss'
import App from '../App.vue'

document.documentElement.dataset.theme='tide'
monitorClient()
async function start(){
  const {user}=await access()
  if(!user?.pro)return location.replace('/?account=pro')
  selectOwner(user.id)
  rememberOwner(user.id)
  createApp(App,{member:user,transfer:transferred(user.id)}).use(createPinia()).mount('#app')
}
void start().catch(()=>{
  document.getElementById('app')!.innerHTML='<p>Не удалось открыть студию. Проверьте соединение. <a href="/archive/">Готовые страницы и резервная копия</a></p>'
})
