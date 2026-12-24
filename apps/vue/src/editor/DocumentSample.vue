<script setup lang="ts">
import {computed,onMounted,onUnmounted,ref,watchEffect} from 'vue'
import {engine,savedRenderHand} from '../handwriting/engine'
import type {Records} from '../data/model'
import {element} from '../rendering/block-drawing'
import {sketchDrawing} from '../rendering/sketch'
import {diagramDrawing} from '../rendering/diagram'
import Icon from '../components/Icon.vue'

const props=defineProps<{records:Records;illustrated?:boolean}>()
const doc=computed(()=>props.records.document)
const excerpt=computed(()=>doc.value.text.trim().replace(/\s+/g,' ').slice(0,100))
const canvas=ref<HTMLElement>(),visible=ref(false),drawn=ref(false)
let observer:IntersectionObserver|undefined
onMounted(()=>{
  observer=new IntersectionObserver(([entry])=>{visible.value=entry.isIntersecting},{rootMargin:'180px'})
  observer.observe(canvas.value!)
})
onUnmounted(()=>observer?.disconnect())

// Use the saved strokes without fetching originals or laying out the whole document.
watchEffect(()=>{
  const target=canvas.value
  if(!target)return
  target.replaceChildren()
  drawn.value=false
  if(!visible.value)return
  try{
    const hand=savedRenderHand(props.records.handwriting)
    const figure=props.illustrated&&doc.value.blocks.find(b=>b.kind==='sketch'||b.kind==='diagram')
    if(figure){
      const drawing=figure.kind==='sketch'?sketchDrawing(figure.drawing,hand,120):diagramDrawing(figure,hand,120)
      const svg=element('svg',{viewBox:'0 0 '+drawing.width+' '+drawing.height,stroke:doc.value.ink==='dark'?'#26343d':'#24569a',fill:'none'})
      svg.append(drawing.draw())
      target.append(svg)
      drawn.value=true
    }
    if(!excerpt.value)return
    const words=excerpt.value.split(' ')
    const lines=['']
    for(const word of words){
      const i=lines.length-1
      if(lines[i]&&lines[i].length+word.length>23){
        if(i===2)break
        lines.push(word)
      }else lines[i]+=(lines[i]?' ':'')+word
    }
    const {page}=engine.render(lines.join('\n'),hand)
    if(!page.querySelector('path'))return
    page.setAttribute('preserveAspectRatio','xMinYMid meet')
    target.append(page)
    drawn.value=true
  }catch{ /* Keep the text excerpt if an older hand cannot be drawn. */ }
})
</script>
<template>
  <span class="sample" aria-hidden="true">
    <span class="paper" :data-ruling="doc.ruling">
      <span ref="canvas" class="sample-ink"></span>
      <span v-if="!drawn" class="fallback">
        <Icon :name="doc.blocks.length?'insert':'page'"/>
        {{excerpt||(doc.blocks.length?'Вставок · '+doc.blocks.length:'Чистый лист')}}
      </span>
    </span>
  </span>
</template>
<style scoped>
.sample{display:grid;place-items:center;padding:16px 16px 0;background:var(--board);border-bottom:1px solid var(--line);overflow:hidden}
.paper{position:relative;width:100%;height:110px;background:#fffefa;border-radius:5px 5px 0 0;box-shadow:0 3px 10px #1837671c}
.paper[data-ruling=grid]{background-image:linear-gradient(#dfeafb 1px,transparent 1px),linear-gradient(90deg,#dfeafb 1px,transparent 1px);background-size:13px 13px}
.paper[data-ruling=dots]{background-image:radial-gradient(#c6d7ec 1px,transparent 1px);background-size:12px 12px}
.paper:is([data-ruling=ruled],[data-ruling=narrow]){background-image:repeating-linear-gradient(transparent 0 20px,#cddff8 20px 21px)}
.sample-ink,.fallback{position:absolute;inset:7px 10px}
.sample-ink{display:flex;align-items:center;gap:5%}
.sample-ink :deep(svg){display:block;width:100%;min-width:0;height:100%}
.fallback{overflow:hidden;overflow-wrap:anywhere;color:#526586;font-size:.8rem}
.fallback .icon{display:block;margin:5px 0}
</style>
