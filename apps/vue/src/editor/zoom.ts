import {computed, ref, watch, type Ref} from 'vue'

// A width that helps with handwriting can hide the edges in the paper preview.
// Keep these preferences local to the screen, outside document history and print data.
export function useSheetZoom(compact:Ref<boolean>, mode:()=> 'edit'|'paper'|'export') {
  const key=computed(()=>'plottery.zoom.'+(compact.value?'compact':'wide')+'.'+mode())
  const zoomed=ref(false)
  watch(key,name=>{
    zoomed.value=!compact.value&&mode()==='edit'
    try{
      const saved=localStorage.getItem(name)
      if(saved==='fit'||saved==='large')zoomed.value=saved==='large'
    }catch{ /* Storage can be disabled in a private browsing session. */ }
  },{immediate:true,flush:'sync'})
  function toggleZoom(){
    zoomed.value=!zoomed.value
    try{localStorage.setItem(key.value,zoomed.value?'large':'fit')}catch{ /* Keep the current view usable. */ }
  }
  return {zoomed,toggleZoom}
}
