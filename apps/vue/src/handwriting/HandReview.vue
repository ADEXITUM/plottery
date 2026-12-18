<script setup lang="ts">
import {computed,ref,onMounted,onBeforeUnmount} from 'vue'
import {engine,type RenderHand} from './engine'
import {alphabets,wrapSample} from './fit'

const props=defineProps<{hand:RenderHand;original:RenderHand;fixed?:boolean}>()
const emit=defineEmits<{letter:[value:string]}>()
const text=defineModel<string>({required:true})
const compare=ref(false)
const host=ref<HTMLElement>()
const width=ref(840)
const resize=new ResizeObserver(([entry])=>{width.value=entry.contentRect.width})
onMounted(()=>resize.observe(host.value!))
onBeforeUnmount(()=>resize.disconnect())
const columns=computed(()=>Math.max(8,Math.min(33,Math.floor(width.value/(compare.value?42:21)))))
const hasText=computed(()=>!!text.value.trim())
const signs=Object.keys(engine.library).filter(c=>!/[а-яёa-z0-9]/i.test(c)).join('')
const groups=[...alphabets.map(({name,letters},i)=>({name,line:i<2?letters+'\n'+letters.toLowerCase():letters})),{name:'Символы',line:signs}]
function draw(value:string){
  const views=(compare.value?[props.original,props.hand]:[props.hand]).map(hand=>engine.render(value,hand,{interactive:true}))
  const w=Math.max(Math.min(340,columns.value*21),...views.map(({page})=>page.viewBox.baseVal.width))
  const h=Math.max(...views.map(({page})=>page.viewBox.baseVal.height))
  return views.map(({page,absent})=>{
    page.setAttribute('viewBox','0 0 '+w+' '+h)
    return {image:page.outerHTML,absent:[...absent]}
  })
}
const preview=computed(()=>draw(wrapSample(text.value,columns.value)))
const sheets=computed(()=>groups.map(({name,line})=>({name,images:draw(wrapSample(line,columns.value))})))
function pick(event:MouseEvent){
  const c=(event.target as Element).closest<SVGGElement>('[data-letter]')?.dataset.letter
  if(c)emit('letter',c)
}
</script>
<template>
  <div ref="host" class="hand-review">
    <div class="review-tools">
      <b v-if="fixed">Образец и алфавиты</b>
      <label v-else for="test-phrase">Проверьте на своём тексте</label>
      <button class="quiet" :aria-pressed="compare" @click="compare=!compare">{{compare?'Только результат':'Сравнить с исходным'}}</button>
    </div>
    <textarea v-if="!fixed" id="test-phrase" v-model="text" rows="2" maxlength="350" placeholder="Напишите фразу…"></textarea>
    <div class="review-tools">
      <p class="meta">Нажмите на любую букву в образце, чтобы её изменить.</p>
      <button v-if="!fixed" class="link-btn" :disabled="!hasText||!!preview.at(-1)?.absent.length" @click="engine.download(text,hand)">Скачать пробу SVG</button>
    </div>
    <div class="samples" :class="{compare}" @click="pick">
      <template v-if="compare"><b>Исходный</b><b>После настройки</b></template>
      <template v-if="hasText">
        <div v-for="(item,i) in preview" :key="i" class="paper phrase" v-html="item.image"></div>
        <div v-if="preview.at(-1)?.absent.length" class="missing">
          Нарисовать знак
          <button v-for="c in preview.at(-1)?.absent" :key="c" class="quiet" @click="emit('letter',c)">{{c}}</button>
        </div>
      </template>
      <template v-for="group in sheets" :key="group.name">
        <h4>{{group.name}}</h4>
        <div v-for="(item,i) in group.images" :key="i" class="paper" v-html="item.image"></div>
      </template>
    </div>
  </div>
</template>
<style scoped>
.review-tools,.missing{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px}
.review-tools label{font-weight:650}
.review-tools button{font-size:.8rem;padding:6px 9px}
textarea{resize:vertical;width:100%;margin:8px 0;border:1px solid var(--line);border-radius:10px;background:var(--surface);padding:10px;font-size:.92rem}
.samples{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;margin-top:12px}
.samples.compare{grid-template-columns:repeat(2,minmax(0,1fr))}
.samples b,.samples h4{color:var(--muted);font-size:.85rem}
.samples h4,.missing{grid-column:1/-1;margin-top:6px}
.missing{justify-content:start;font-size:.88rem}
.paper{border-radius:10px;background:#fafbff;border:1px solid var(--line);padding:4px 10px;overflow:auto}
.paper :deep(svg){display:block;width:100%}
@media(max-width:520px){
  .review-tools button{padding:4px 6px}
  .paper{padding:4px}
  .samples h4{margin-block:4px 0}
}
.paper :deep([data-letter]){cursor:pointer}
.paper :deep([data-letter]:hover){stroke:#197f79}
.phrase{max-height:260px}
</style>
