import { createApp } from 'vue'
import { createPinia } from 'pinia'
import {prepareOffline} from './offline'
import App from './App.vue'
import './studio.scss'
import './new-design.scss'

createApp(App).use(createPinia()).mount('#app')
void prepareOffline()
