import {ref} from 'vue'

export const offlineStatus=ref('')
export const updateReady=ref(false)
export const checking=ref(false)
export const updateMessage=ref('')
let registration:ServiceWorkerRegistration|undefined
let lastCheck=0

function reportVersion(){
  navigator.serviceWorker.controller?.postMessage('plottery-version')
}
export async function checkForUpdate(manual=false){
  if(!registration||checking.value||!manual&&Date.now()-lastCheck<30000)return
  lastCheck=Date.now()
  checking.value=true
  updateMessage.value=''
  try{
    const reg=await registration.update()
    if(manual)updateMessage.value=reg.installing||reg.waiting?'Загружаем обновление…':'Установлена актуальная версия.'
    reportVersion()
  }catch{
    if(manual)updateMessage.value='Не удалось проверить обновления. Проверьте соединение.'
  }finally{checking.value=false}
}
export async function prepareOffline(){
  if(!import.meta.env.PROD)return
  offlineStatus.value='Готовим студию для работы без сети…'
  try{
    const sw=navigator.serviceWorker
    sw.addEventListener('message',event=>{
      if(event.source!==sw.controller||event.data?.kind!=='plottery-version')return
      updateReady.value=event.data.update===true
      if(updateReady.value)updateMessage.value=''
    })
    sw.addEventListener('controllerchange',reportVersion)
    const reg=await sw.register('./sw.js',{updateViaCache:'none'})
    registration=reg
    lastCheck=Date.now()
    function status(){
      if(reg.active)offlineStatus.value='Студия готова к работе без сети.'
      reportVersion()
    }
    function watch(){
      const worker=reg.installing
      worker?.addEventListener('statechange',()=>{
        if(worker.state==='redundant'){
          if(!reg.active)offlineStatus.value='Автономная версия недоступна. Проверьте место и сеть.'
          else updateMessage.value='Обновление не загрузилось. Сохранена предыдущая версия.'
        }else if(worker.state==='activated')status()
      })
    }
    watch()
    reg.addEventListener('updatefound',watch)
    status()
    window.addEventListener('online',()=>{lastCheck=0;void checkForUpdate()})
    window.addEventListener('pageshow',reportVersion)
    const checkVisible=()=>{if(!document.hidden)void checkForUpdate()}
    window.addEventListener('focus',checkVisible)
    document.addEventListener('visibilitychange',checkVisible)
    window.setInterval(checkVisible,5*60*1000)
  }catch{offlineStatus.value='Браузер не смог подготовить автономную версию.'}
}
