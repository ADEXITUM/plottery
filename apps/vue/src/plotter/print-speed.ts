import {ref,watch} from 'vue'
import {defaultPrintSpeed,type PrintSpeed} from './timing'

const key='plottery.print-speed'
export const printSpeed=ref<PrintSpeed>(defaultPrintSpeed)
try{if(localStorage.getItem(key)==='standard')printSpeed.value='standard'}catch{ /* Storage disabled. */ }
watch(printSpeed,value=>{
  try{localStorage.setItem(key,value)}catch{ /* Keep the in-session choice. */ }
})
