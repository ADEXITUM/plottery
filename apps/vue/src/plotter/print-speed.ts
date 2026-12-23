import {ref,watch} from 'vue'
import type {PrintSpeed} from './timing'

const key='plottery.print-speed'
export const printSpeed=ref<PrintSpeed>('standard')
try{if(localStorage.getItem(key)==='fast')printSpeed.value='fast'}catch{ /* Storage disabled. */ }
watch(printSpeed,value=>{
  try{localStorage.setItem(key,value)}catch{ /* Keep the in-session choice. */ }
})
