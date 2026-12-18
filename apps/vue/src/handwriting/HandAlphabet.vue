<script setup lang="ts">
import {computed,ref} from 'vue'
import {engine,type RenderHand} from './engine'
import type {Glyph,Notebook} from '../data/model'
import {alphabets,exampleWord,inContext} from './fit'
import LetterChoices from './LetterChoices.vue'
import GlyphEditor from './GlyphEditor.vue'

const props=defineProps<{hand:RenderHand;text:string;drawings:Record<string,Glyph>;lines:Notebook['letters']}>()
const letter=defineModel<string>({required:true})
const emit=defineEmits<{choose:[value:number|'own',multiple:boolean];apply:[lines:Notebook['letters'][string]];reset:[];editing:[active:boolean]}>()
const letterGroups=alphabets.map(group=>group.letters).join('')
const groups=computed(()=>{
  const other=[...new Set([...Object.keys(engine.library),...Object.keys(props.drawings),...props.text])]
    .filter(c=>!letterGroups.includes(c.toUpperCase())&&!/\s/u.test(c))
  return [...alphabets,{name:'Символы',letters:other.join('')}]
})
const group=computed(()=>{
  const index=alphabets.findIndex(g=>g.letters.includes(letter.value.toUpperCase()))
  return index<0?3:index
})
const capitals=computed(()=>letter.value===letter.value.toUpperCase())
const multiple=ref(false)
function selectGroup(i:number){
  if(i===group.value)return
  const first=groups.value[i].letters[0]
  letter.value=i<2?first.toLowerCase():first
}
const chars=computed(()=>Array.from(groups.value[group.value].letters))
const context=computed(()=>{
  const c=letter.value
  const found=inContext(props.text,c)
  if(found!==c)return found
  return window.PocherkSymbolExamples[c]??exampleWord(c)
})
const example=computed(()=>{
  const c=letter.value,hand=props.hand
  const forms=hand.personalForms?.[c]?undefined:hand.forms[c]
  // A short word may only contain one occurrence. Show each enabled
  // variant in the same word even if the seed would always pick the first.
  if(!forms||forms.length<2)return engine.render(context.value,hand).page.outerHTML
  const word=context.value.split(' ').find(w=>w.includes(c))??c
  return forms.map(i=>engine.render(word,hand,{force:{[c]:i}}).page.outerHTML).join('')
})
const count=computed(()=>props.hand.forms[letter.value]?.length??0)
</script>

<template>
  <section class="alphabet">
    <div class="alphabet-tabs" role="group" aria-label="Группа знаков">
      <button v-for="(g,i) in groups" :key="g.name" :aria-pressed="group===i" @click="selectGroup(i)">{{g.name}}</button>
    </div>
    <div class="alphabet-grid" role="group" aria-label="Алфавит">
      <button v-for="c in chars" :key="c" :aria-pressed="c===(group<2?letter.toUpperCase():letter)"
        :class="{changed:[c,c.toLowerCase()].some(k=>hand.forms[k]?.length||hand.personalForms?.[k])}"
        @click="letter=group<2&&!capitals?c.toLowerCase():c">{{c}}</button>
    </div>
    <div class="letter-bar">
      <h3>Знак «{{letter}}»</h3>
      <div v-if="group<2" class="case-pick" role="group" aria-label="Регистр">
        <button :aria-pressed="!capitals" @click="letter=letter.toLowerCase()">{{letter.toLowerCase()}} · Строчная</button>
        <button :aria-pressed="capitals" @click="letter=letter.toUpperCase()">{{letter.toUpperCase()}} · Прописная</button>
      </div>
      <button v-if="count||hand.personalForms?.[letter]" class="link-btn" @click="emit('reset')">Как в семействе</button>
    </div>
    <div class="letter-work">
      <div>
        <LetterChoices v-if="engine.library[letter]||drawings[letter]" :letter="letter" :hand="hand" :own="drawings[letter]" @choose="emit('choose',$event,multiple||count>1)"/>
        <label v-if="engine.library[letter]?.length>1" class="mix">
          <input type="checkbox" :checked="multiple||count>1" @change="multiple=($event.target as HTMLInputElement).checked;if(!multiple&&count>1)emit('choose',hand.forms[letter]![0],false)"> Чередовать варианты
        </label>
      </div>
      <div v-if="engine.library[letter]||drawings[letter]" class="letter-word" v-html="example"></div>
      <p v-else class="meta">У этого знака пока нет начертания. Нарисуйте своё.</p>
    </div>
    <GlyphEditor :key="letter" :letter="letter" :hand="hand" :text="context" :lines="lines[letter]" @editing="emit('editing',$event)" @apply="emit('apply',$event)"/>
  </section>
</template>

<style scoped>
.alphabet-tabs,.case-pick{display:flex;gap:3px;border-radius:10px;background:var(--bg);padding:4px}
.alphabet-tabs{max-width:490px;margin:0 auto 16px}
.alphabet-tabs button,.case-pick button{flex:1;padding:7px 9px;font-weight:600;border-radius:7px;font-size:.86rem;color:var(--muted);white-space:nowrap}
.alphabet-tabs [aria-pressed=true],.case-pick [aria-pressed=true]{color:var(--accent);background:var(--surface);box-shadow:0 1px 5px #182b501a}
.alphabet-grid{display:grid;grid-template-columns:repeat(11,minmax(0,1fr));gap:6px}
.alphabet-grid button{position:relative;border:1px solid var(--line);padding:6px 0;border-radius:8px;font-size:1.04rem;font-weight:550;min-height:38px}
.alphabet-grid button.changed::after{content:'';position:absolute;bottom:4px;left:calc(50% - 2px);border-radius:50%;background:var(--accent);width:4px;height:4px}
.alphabet-grid button:hover{background:var(--tint)}
.alphabet-grid button[aria-pressed=true]{background:var(--btn);border-color:var(--btn);color:var(--btn-text)}
.alphabet-grid button[aria-pressed=true]::after{background:currentColor}
.letter-bar,.letter-work{display:flex;align-items:center;gap:10px 18px;flex-wrap:wrap}
.letter-bar{margin:20px 0 12px;border-top:1px solid var(--line);padding-top:14px}
.letter-bar h3{font-size:1.05rem}
.letter-bar .link-btn{margin-left:auto;font-size:.8rem}
.letter-work>div{flex:1 1 260px;min-width:0}
.letter-work :deep(fieldset){min-width:0;margin:0}
.letter-work :deep(legend){font-size:.8rem;color:var(--muted);margin-bottom:6px}
.letter-work :deep(.glyphs){grid-template-columns:repeat(auto-fit,minmax(74px,1fr))}
.letter-work :deep(.glyphs small){display:block;font-size:.68rem;line-height:1.15;overflow-wrap:anywhere}
.letter-work :deep(.glyphs button[aria-pressed=true]){border-color:var(--accent);background:var(--tint)}
.letter-word{background:#fafbff;border-radius:10px;padding:8px}
.letter-word :deep(svg){display:block;width:100%;height:100px}
.letter-word:has(svg+svg) :deep(svg){height:60px}
.mix{display:flex;align-items:center;gap:5px;color:var(--muted);font-size:.83rem;margin-top:8px}
.mix input{accent-color:var(--accent)}
@media(max-width:600px){
  .alphabet-grid{grid-template-columns:repeat(7,minmax(0,1fr));gap:4px}
  .alphabet-tabs button,.case-pick button{padding:7px 3px;font-size:.77rem}
  .letter-bar{gap:6px}
  .letter-word :deep(svg){height:62px}
}
</style>
