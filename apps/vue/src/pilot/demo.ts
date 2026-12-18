import {createApp} from 'vue'
import '../studio.scss'
import '../new-design.scss'
import Sample from '../sample/Sample.vue'

document.title='Пробная печать · Plottery'
createApp(Sample).mount('#app')
