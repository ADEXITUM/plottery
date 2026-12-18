import { createApp } from 'vue'
import {prepareOffline} from './offline'
import './studio.scss'
import './new-design.scss'

// Keep the studio's repository, recovery and USB session out of the sample.
if(new URLSearchParams(location.search).has('sample')){
  document.title='Проба почерка · Plottery'
  void import('./sample/Sample.vue').then(({default:Sample})=>createApp(Sample).mount('#app'))
}else{
  void Promise.all([import('./App.vue'),import('pinia')]).then(([{default:App},{createPinia}])=>{
    createApp(App).use(createPinia()).mount('#app')
  })
}
void prepareOffline()
