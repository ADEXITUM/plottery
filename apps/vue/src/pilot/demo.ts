import {monitorClient} from './track'
import {createApp} from 'vue'
import '../studio.scss'
import '../new-design.scss'
import './motion.css'

document.documentElement.dataset.theme='tide'
monitorClient()
if(location.pathname==='/'&&location.hash==='#check')history.replaceState(null,'','/#plotters')
const studio=location.pathname==='/studio/'||new URLSearchParams(location.search).has('sample')
document.title=studio?'Студия · Пробная печать · Plottery':
  location.pathname==='/plotters/'?'Поддерживаемые плоттеры · Plottery':
  location.pathname==='/partners/'?'Продавцам плоттеров · Plottery':'Plottery — программа для пишущего плоттера'
// Separate import sites keep Vite's async styles attached to the correct entry.
const loadStudio=()=>import('../sample/Sample.vue')
const loadHome=()=>import('./Landing.vue')
void (studio?loadStudio:loadHome)()
  .then(({default:Page})=>createApp(Page).mount('#app'))
  .catch(()=>{document.getElementById('app')!.textContent='Не удалось загрузить Plottery. Проверьте сеть и обновите страницу.'})
