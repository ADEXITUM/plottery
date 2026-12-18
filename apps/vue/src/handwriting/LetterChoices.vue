<script setup lang="ts">
import {ref,watchEffect} from 'vue'
import {engine,formName,type RenderHand} from './engine'
import type {Glyph} from '../data/model'
const props=defineProps<{letter:string;hand:RenderHand;own?:Glyph}>()
const emit=defineEmits<{choose:[number|'own']}>()
const host=ref<HTMLElement>()
watchEffect(()=>{
  const row=host.value
  if(!row) return
  const {letter,hand}=props
  const variants=engine.library[letter]||[]
  const selected=hand.forms[letter]||(variants.length?[engine.baseForm(hand.family,letter)]:[])
  const choices:(number|'own')[]=variants.map((_,i)=>i)
    .sort((a,b)=>Number(!!formName(letter,b))-Number(!!formName(letter,a)))
  if(props.own) choices.push('own')
  const images=choices.map(i=>{
    const button=document.createElement('button')
    const pic=i==='own'?engine.render(letter,{...hand,personalForms:{[letter]:props.own!}}).page:engine.render(letter,hand,{force:{[letter]:i}}).page
    pic.lastElementChild?.setAttribute('stroke','currentColor')
    const isOwn=!!hand.personalForms?.[letter]
    const name=i==='own'?'Своё':formName(letter,i)
    button.setAttribute('aria-label',i==='own'?'Своё начертание '+letter:letter+', '+(name??'вариант '+(i+1)))
    button.setAttribute('aria-pressed',String(i==='own'?isOwn:!isOwn&&selected.includes(i)))
    button.onclick=()=>emit('choose',i); button.append(pic)
    if(name) {const label=document.createElement('small');label.textContent=name;button.append(label)}
    return button
  })
  const focused=Array.from(row.children).indexOf(document.activeElement!)
  row.replaceChildren(...images)
  images[focused]?.focus({preventScroll:true})
  const boxes=images.map(b=>b.querySelector('g')!.getBBox()), x=Math.min(...boxes.map(b=>b.x))-5,y=Math.min(...boxes.map(b=>b.y))-5
  const view=[x,y,Math.max(...boxes.map(b=>b.x+b.width))-x+5,Math.max(...boxes.map(b=>b.y+b.height))-y+5].join(' ')
  for(const b of images) b.firstElementChild!.setAttribute('viewBox',view)
},{flush:'post'})
</script>
<template><fieldset><legend>Начертание «{{letter}}»</legend><div ref="host" class="glyphs"></div></fieldset></template>
