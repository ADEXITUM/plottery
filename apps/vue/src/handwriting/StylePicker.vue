<script setup lang="ts">
import {computed,nextTick,onMounted,ref,shallowRef} from 'vue'
import {snapshot,useStudio} from '../data/store'
import type {BedProfile,Hand,LetterDocument,Records,Notebook,SavedHand} from '../data/model'
import {typeset} from '../rendering/pages'
import {engine,savedRenderHand} from './engine'
import {axes,axisValue,wrapSample} from './fit'
import {handwritingSample} from './samples'
import HandComparison from './HandComparison.vue'
import HandAlphabet from './HandAlphabet.vue'
import PhotoFit from './PhotoFit.vue'
import HandTime from './HandTime.vue'
import HandReview from './HandReview.vue'

const props=defineProps<{
  doc:LetterDocument;bed?:BedProfile;selection:string;pageCount:number
  welcome:boolean;adding?:boolean;editing?:boolean;target?:SavedHand
}>()
const emit=defineEmits<{close:[];apply:[handwriting:Records['handwriting']]}>()
const store=useStudio()
const mode=ref<'examples'|'photo'>('examples')
const modal=ref<HTMLDialogElement>(),body=ref<HTMLElement>()
const original=snapshot(props.target?.handwriting??store.state.handwriting)
const initial=savedRenderHand(original)
const comparison=ref<InstanceType<typeof HandComparison>>()
const base=ref<Hand>({...original.hand})
const draft=ref<Hand>({...base.value})
const boost=shallowRef<{before:Hand;after:Hand}>()
const canRestore=computed(()=>boost.value?.after===draft.value)
function faster(patch:Pick<Hand,'forms'|'joins'|'locked'>){
  const before=draft.value
  draft.value={...before,...patch}
  boost.value={before,after:draft.value}
}
function restore(){
  if(boost.value&&canRestore.value)draft.value=boost.value.before
  boost.value=undefined
}
const libraryOnly=ref([...original.libraryOnly??[]])
const connected=original.notebook.connected??[]
const edits=ref<Notebook['letters']>({})
const lines=computed(()=>({...original.notebook.letters,...edits.value}))
const drawings=computed(()=>window.PocherkStrokes.compile(lines.value,connected))
const newHand=computed(()=>{
  const personalForms={...drawings.value}
  for(const c of libraryOnly.value)delete personalForms[c]
  return {...draft.value,personalForms}
})
const steps=['Подбор','Параметры','Буквы','Проверка']
const step=ref(props.editing?2:0),reached=ref(step.value)
const source=props.selection.trim()||props.doc.text.trim()
const material=handwritingSample(source)
const letter=ref(Array.from(source.normalize('NFC')).find(c=>/[а-яёa-z]/i.test(c))??'а')
const phrase=ref(material.fallback?'Маша пишет письмо. Hello, June! 123':Array.from(source).slice(0,160).join(''))
const live=computed(()=>engine.render(wrapSample(phrase.value.trim()||material.sample,21),newHand.value,{interactive:true}).page.outerHTML)
const total=computed(()=>typeset(props.doc,newHand.value,props.bed).count)
const name=ref(props.target?.name??''),author=ref(props.target?.author??store.state.user.name)
const save=ref(!!props.adding||!!props.target||!!props.editing)
const copying=ref(false),busy=ref(false),error=ref('')
const updating=computed(()=>!!props.target&&!copying.value)
const record=computed(()=>{
  const hand={...draft.value}
  if(JSON.stringify(hand)!==JSON.stringify(original.hand)||Object.keys(edits.value).length||
    libraryOnly.value.join()!==(original.libraryOnly??[]).join())delete hand.review
  return {...original,hand,notebook:{...original.notebook,letters:lines.value},libraryOnly:libraryOnly.value}
})
const match=computed(()=>store.matchingHand(record.value))
const duplicate=computed(()=>!copying.value&&!updating.value&&match.value)
const saveLabel=computed(()=>!save.value||duplicate.value?'Применить почерк':updating.value?'Обновить и применить':copying.value?'Сохранить копию и применить':'Сохранить и применить')
function copyMode(){
  copying.value=!copying.value
  name.value=copying.value?((props.target??match.value)?.name+' · копия').slice(0,60):props.target?.name??''
  save.value=true
}
function chooseBasis(hand:Hand){
  // Keep later manual edits when revisiting an earlier comparison.
  const previous=base.value,updated={...hand,forms:{...hand.forms}}
  for(const key of draft.value.locked as (typeof axes[number]['key'])[]){
    if(axes.some(axis=>axis.key===key)&&draft.value[key]!==previous[key])Object.assign(updated,{[key]:draft.value[key]})
  }
  for(const c of new Set([...Object.keys(draft.value.forms),...Object.keys(previous.forms)])){
    if(draft.value.forms[c]===previous.forms[c])continue
    if(c in draft.value.forms)updated.forms[c]=draft.value.forms[c]
    else delete updated.forms[c]
  }
  if(draft.value.connection!==previous.connection)updated.connection=draft.value.connection
  if(draft.value.seed!==previous.seed)updated.seed=draft.value.seed
  updated.locked=draft.value.locked
  base.value=hand
  draft.value=updated
}
function setAxis(key:typeof axes[number]['key'],event:Event){
  const value=(event.target as HTMLInputElement).valueAsNumber
  draft.value={...draft.value,[key]:value,locked:[...new Set([...draft.value.locked,key])]}
}
function chooseLetter(value:number|'own'|'base',multiple=false){
  const c=letter.value,skipped=new Set(libraryOnly.value)
  if(value==='own')skipped.delete(c)
  else{
    const forms={...draft.value.forms}
    if(value==='base')delete forms[c]
    else {
      const current=forms[c]??[engine.baseForm(draft.value.family,c)]
      if(!multiple)forms[c]=[value]
      else if(!current.includes(value))forms[c]=[...current,value]
      else if(current.length>1)forms[c]=current.filter(i=>i!==value)
    }
    draft.value={...draft.value,forms}
    if(drawings.value[c])skipped.add(c)
  }
  libraryOnly.value=[...skipped]
}
function changeNodes(strokes:Notebook['letters'][string]){
  edits.value[letter.value]=strokes
  chooseLetter('own')
}
function resetAxes(){
  draft.value={...base.value,forms:draft.value.forms}
}
async function go(index:number){
  if(busy.value)return
  error.value=''
  reached.value=Math.max(reached.value,index)
  step.value=index
  await nextTick()
  body.value?.scrollTo({top:0})
  body.value?.focus({preventScroll:true})
}
function inspect(c:string){
  letter.value=c
  void go(2)
}
function pick(event:MouseEvent){
  const c=(event.target as Element).closest<SVGGElement>('[data-letter]')?.dataset.letter
  if(c)inspect(c)
}
function close(){
  if(!busy.value){modal.value?.close();emit('close')}
}
async function apply(){
  if(busy.value||save.value&&!duplicate.value&&!name.value.trim())return
  busy.value=true;error.value=''
  const value=snapshot(record.value)
  try {
    if(save.value&&!duplicate.value)value.savedId=await store.saveHand(name.value,author.value,value,updating.value?props.target?.id:undefined)
    else value.savedId=props.target?.id??match.value?.id
    modal.value?.close();emit('apply',value)
  } catch {error.value='Не удалось сохранить почерк. Попробуйте снова.'}
  finally{busy.value=false}
}
onMounted(()=>modal.value?.showModal())
</script>

<template>
  <dialog ref="modal" class="style-picker" aria-labelledby="style-title" @cancel.prevent="close">
    <header class="picker-head">
      <h2 id="style-title" tabindex="-1" autofocus>{{target?target.name:editing?'Настройка почерка':'Подбор почерка'}}</h2>
      <button type="button" class="dismiss" aria-label="Закрыть подбор почерка" :disabled="busy" @click="close">×</button>
    </header>
    <ol class="stage-track" aria-label="Шаги подбора">
      <li v-for="(stage,i) in steps" :key="stage">
        <button :aria-current="i===step?'step':undefined" :class="{past:i<step}" :disabled="busy||i>reached" @click="go(i)">
          <span aria-hidden="true">{{i<step?'✓':i+1}}</span>{{stage}}
        </button>
      </li>
    </ol>
    <div ref="body" class="picker-body" tabindex="-1" :aria-label="steps[step]">
      <div v-if="step===0" class="photo-tabs">
        <button class="quiet" :aria-pressed="mode==='examples'" @click="mode='examples'">По примерам</button>
        <button class="quiet" :aria-pressed="mode==='photo'" @click="mode='photo'">По фото · локально</button>
      </div>
      <PhotoFit v-if="step===0&&mode==='photo'" @choose="hand=>{chooseBasis(hand);go(1)}"/>
      <HandComparison ref="comparison" v-show="step===0&&mode==='examples'" :text="source" :selection="!!selection.trim()" :hand="base" :personal="initial.personalForms" @change="chooseBasis"/>
      <template v-if="step===1">
        <p v-if="connected.length" class="meta">Личные штрихи сохранятся при смене стиля. Во вкладке «Буквы» их можно исправить или заменить.</p>
        <div class="family-pick" role="group" aria-label="Семейство почерка">
          <button v-for="(family,id) in engine.families" :key="id" :aria-pressed="(draft.family??'round')===id"
            @click="draft=engine.withFamily(draft,id)">{{family.name}}</button>
        </div>
        <div class="tune-grid">
          <div class="axis-list">
            <label v-for="axis in axes" :key="axis.key">
              <span>{{axis.name}}</span><output>{{axisValue(draft,axis)}}{{axis.unit}}</output>
              <input type="range" :aria-label="axis.name" :min="axis.min" :max="axis.max" :value="axisValue(draft,axis)" @input="setAxis(axis.key,$event)">
            </label>
            <label>Форма соединений
              <select aria-label="Форма соединений" :value="draft.connection??'balanced'" @change="draft={...draft,connection:($event.target as HTMLSelectElement).value as Hand['connection']}">
                <option value="balanced">Смешанные</option><option value="flat">Прямые</option>
                <option value="wave">Волной</option><option value="arch">Дугой</option>
              </select>
            </label>
            <button class="link-btn" @click="resetAxes">Сбросить параметры</button>
          </div>
          <div class="live-sample">
            <label>Текст для пробы<textarea v-model="phrase" rows="3" maxlength="350"></textarea></label>
            <div class="live-ink" @click="pick" v-html="live"></div>
            <button class="link-btn" title="Изменить повторы во всём документе, сохранив настройки" @click="draft.seed=(draft.seed+1)>>>0">Написать ещё раз</button>
            <p class="meta">Нажмите на букву в образце, чтобы изменить её.</p>
            <div v-if="mode==='photo'" class="focus-letters">Уточнить буквы
              <button v-for="c in 'тпрч'" :key="c" class="quiet" :aria-label="'Уточнить '+c" @click="inspect(c)">{{c}}</button>
            </div>
            <HandTime :hand="newHand" :undo="canRestore" @faster="faster" @restore="restore"/>
          </div>
        </div>
      </template>
      <HandAlphabet v-if="step===2" v-model="letter" :hand="newHand" :text="phrase+' '+source" :drawings="drawings" :lines="lines"
        @choose="chooseLetter" @apply="changeNodes" @reset="chooseLetter('base')"/>
      <template v-if="step===3">
        <HandTime :hand="newHand" :undo="canRestore" @faster="faster" @restore="restore"/>
        <HandReview v-model="phrase" :hand="newHand" :original="initial" @letter="inspect"/>
      </template>
    </div>
    <footer class="picker-footer">
      <template v-if="step===3">
        <div class="save-tools">
          <label v-if="!duplicate" class="save-choice"><input v-model="save" type="checkbox" :disabled="busy">
            {{updating?'Обновить «'+target?.name+'»':'Сохранить в мои почерки'}}
          </label>
          <span v-else>Уже сохранён · {{match?.name}}</span>
          <button v-if="target||duplicate||copying" class="link-btn" :disabled="busy" @click="copyMode">{{copying?'Не создавать копию':'Создать копию'}}</button>
          <span v-if="doc.text.trim()||doc.blocks.length" class="meta">{{total===pageCount?'Листов в документе · '+total:'Листов после смены · '+pageCount+' → '+total}}</span>
        </div>
        <div v-if="save&&!duplicate" class="name-fields">
          <label>Название<input v-model="name" :disabled="busy" maxlength="60" placeholder="Для конспектов"></label>
          <label>Автор<input v-model="author" :disabled="busy" maxlength="60" placeholder="Имя, если нужно"></label>
        </div>
        <p v-if="error" class="warning" role="alert">{{error}}</p>
      </template>
      <div class="picker-actions">
        <button type="button" class="quiet" :disabled="busy" @click="step?go(step-1):close()">{{step||welcome?'Назад':'Отмена'}}</button>
        <button v-if="step<3" v-show="step!==0||mode==='examples'" :class="step===0&&comparison?.round?'quiet':'primary'" @click="go(step+1)">{{['Перейти к параметрам','Настроить буквы','Посмотреть результат'][step]}}</button>
        <button v-else class="primary" :disabled="busy||save&&!duplicate&&!name.trim()" @click="apply">{{saveLabel}}</button>
      </div>
    </footer>
  </dialog>
</template>

<style scoped>
.photo-tabs{display:flex;justify-content:center;gap:6px;margin:0 0 12px;flex-wrap:wrap}
@media(max-width:570px){.photo-tabs{display:grid;grid-template-columns:1fr 1.15fr;gap:4px}.photo-tabs .quiet{padding:7px 3px;font-size:.78rem;white-space:normal}}
.photo-tabs [aria-pressed=true]{background:var(--tint);color:var(--accent)}
.style-picker{width:min(914px,calc(100% - 28px));max-height:calc(100dvh - 28px);margin:auto;padding:0;border:1px solid var(--line);border-radius:18px;background:var(--surface);color:var(--text);overflow:hidden;--gutter:clamp(16px,3vw,28px)}
.style-picker[open]{display:flex;flex-direction:column}
.style-picker::backdrop{background:#101c378f}
.picker-head,.picker-actions,.save-tools,.save-choice{display:flex;align-items:center;gap:10px}
.picker-head,.picker-actions{justify-content:space-between}
.picker-head{padding:15px var(--gutter) 12px}
.picker-head h2{font-size:clamp(1.1rem,3vw,1.4rem);letter-spacing:-.03em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.picker-head h2:focus,.picker-body:focus{outline:none}
.picker-head .dismiss{width:34px;height:34px;flex:none}
.stage-track{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:0;padding:0 var(--gutter) 16px;list-style:none;border-bottom:1px solid var(--line)}
.stage-track button{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:9px 2px;border-radius:9px;font-size:.88rem;font-weight:600;color:var(--muted);background:var(--bg);border:1px solid transparent}
.stage-track span{display:grid;place-items:center;width:22px;height:22px;background:var(--line);border-radius:50%;font-size:.8rem}
.stage-track [aria-current=step]{border-color:var(--accent);color:var(--accent);background:var(--tint)}
.stage-track [aria-current=step] span{background:var(--btn);color:var(--btn-text)}
.stage-track .past{background:color-mix(in srgb,#1eaa84 13%,var(--surface));color:light-dark(#14674f,#82e3c9)}
.stage-track .past span{background:#167b60;color:white}
.stage-track button:disabled{opacity:.58;cursor:not-allowed}
.picker-body{padding:20px var(--gutter) 24px;overflow:auto;min-height:0;overscroll-behavior:contain}
.family-pick{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;background:var(--bg);border-radius:10px;padding:4px;margin-bottom:16px}
@media(max-width:590px){.family-pick{grid-template-columns:repeat(2,minmax(0,1fr))}}
.family-pick button{padding:7px;flex:1;color:var(--muted);font-size:.84rem;font-weight:600;border-radius:7px}
.family-pick button[aria-pressed=true]{background:var(--surface);color:var(--accent);box-shadow:0 1px 5px #182b501a}
.tune-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:clamp(20px,4vw,38px);align-items:start}
.axis-list{display:grid;gap:8px}
.live-sample{position:sticky;top:0}
.live-sample > button{padding:5px 8px;margin-bottom:8px;font-size:.85rem}
.focus-letters{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:8px;font-size:.84rem;color:var(--muted)}
.focus-letters button{width:32px;height:32px;padding:0}
.axis-list label{display:grid;grid-template-columns:1fr auto;gap:2px 8px;font-size:.86rem}
.axis-list output{color:var(--muted);font-variant-numeric:tabular-nums}
.axis-list input[type=range]{grid-column:1/-1;margin:0;width:100%;min-height:20px}
.axis-list button{justify-self:start}
input{accent-color:var(--accent)}
.live-sample label,.name-fields label{display:grid;gap:4px;font-size:.84rem;color:var(--muted);min-width:0}
.live-sample textarea,.name-fields input{border:1px solid var(--line);border-radius:8px;color:var(--text);background:var(--surface);padding:8px 10px;font-size:.9rem;width:100%;min-width:0;resize:vertical}
.live-ink{margin:12px 0;max-height:300px;overflow:auto;background:#fafbff;border:1px solid var(--line);border-radius:12px;padding:10px}
.live-ink :deep(svg){width:100%;display:block}
.live-ink :deep([data-letter]){cursor:pointer}
.live-ink :deep([data-letter]:hover){stroke:#197f79}
.picker-footer{flex:none;padding:14px var(--gutter);border-top:1px solid var(--line);background:var(--surface)}
.picker-actions button{min-height:42px}
.save-tools{flex-wrap:wrap;font-size:.86rem;margin-bottom:10px;overflow-wrap:anywhere}
.save-tools .link-btn{padding:3px 6px;font-size:.82rem}
.save-tools .meta{margin-left:auto}
.name-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px}
@media(max-width:660px){
  .stage-track button{flex-direction:column;font-size:clamp(.62rem,2.7vw,.82rem);gap:4px;padding:5px 0}
  .stage-track{gap:4px;padding-bottom:10px}
  .picker-head{padding-block:9px}
  .picker-body{padding-block:12px}
  .picker-footer{padding-block:10px;max-height:45dvh;overflow:auto}
  .picker-actions button{padding-inline:9px;font-size:.83rem}
  .tune-grid{grid-template-columns:minmax(0,1fr);gap:14px}
  .live-sample{order:-1;position:static}
  .live-ink{max-height:160px}
  .save-tools{font-size:.78rem;gap:6px}
  .save-tools .meta{margin-left:0}
}
@media(max-height:520px){
  .style-picker[open]{display:block;overflow:auto}
  .picker-footer{max-height:none}
}
</style>
