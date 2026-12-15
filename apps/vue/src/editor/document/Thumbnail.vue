<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount} from 'vue'
import type {Reader} from './reader'
const props=defineProps<{reader:Reader;index:number}>()
const box=ref<HTMLSpanElement>(),preview=ref('')
let observer:IntersectionObserver
onMounted(()=>{
  observer=new IntersectionObserver(async entries=>{
    if(!entries.some(e=>e.isIntersecting))return
    observer.disconnect()
    try{
      const page=await props.reader.page(props.index)
      preview.value=(await page.render(92)).toDataURL('image/jpeg',.72)
    }catch{/* Main viewer handles page errors. */}
  })
  observer.observe(box.value!)
})
onBeforeUnmount(()=>observer.disconnect())
</script>
<template><span ref="box"><img v-if="preview" :src="preview" alt="">{{index+1}}</span></template>
<style scoped>
span{display:block;min-height:72px}
img{display:block;width:100%;max-height:98px;margin-bottom:4px;object-fit:contain}
</style>
