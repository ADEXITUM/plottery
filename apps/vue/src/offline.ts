import {ref} from 'vue'
import {desktop} from './plotter/shell'
export const offlineStatus=ref('')
export async function prepareOffline(){
  if(!import.meta.env.PROD||desktop)return
  offlineStatus.value='Готовим студию для работы без сети…'
  try{
    const registration=await navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'})
    function update(){
      offlineStatus.value=registration.waiting
        ?'Обновление готово. Оно установится после закрытия всех вкладок студии.'
        :registration.active?'Студия готова к работе без сети.':'Готовим студию для работы без сети…'
    }
    function watch(){
      const worker=registration.installing
      worker?.addEventListener('statechange',()=>{
        if(worker.state==='redundant'&&!registration.active)offlineStatus.value='Автономная версия недоступна. Проверьте место и сеть.'
        else update()
      })
    }
    watch()
    registration.addEventListener('updatefound',watch)
    navigator.serviceWorker.addEventListener('controllerchange',update)
    update()
  }catch{offlineStatus.value='Браузер не смог подготовить автономную версию.'}
}
