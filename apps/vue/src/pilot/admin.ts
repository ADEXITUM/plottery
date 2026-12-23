import {createApp} from 'vue'
import '../studio.scss'
import '../new-design.scss'
import Admin from '../admin/Admin.vue'

document.documentElement.dataset.theme='tide'
document.title='Панель владельца · Plottery'
createApp(Admin).mount('#app')
