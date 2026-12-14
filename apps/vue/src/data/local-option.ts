import {ref,watch} from 'vue'

// UI preferences belong to this browser profile and never travel with a document.
export function useLocalOption(key:string) {
  const enabled=ref(false)
  try{enabled.value=localStorage.getItem(key)==='1'}catch{ /* Private profiles can disable storage. */ }
  watch(enabled,value=>{
    try{localStorage.setItem(key,value?'1':'0')}catch{ /* Keep the choice for this session. */ }
  })
  return enabled
}
