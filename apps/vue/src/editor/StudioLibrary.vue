<script setup lang="ts">
import {computed,nextTick,onMounted,ref,watch} from 'vue'
import {useStudio} from '../data/store'
import {engine} from '../handwriting/engine'
import Icon from '../components/Icon.vue'
import DocumentSample from './DocumentSample.vue'
import LocalLibrary from './LocalLibrary.vue'
import DocumentFiles from './DocumentFiles.vue'
import type {DocumentCopy,Library,PrintCopy} from '../data/model'

export type LibraryView=keyof Library
const props=defineProps<{initial:LibraryView;readOnly?:boolean}>()
const emit=defineEmits<{close:[];opened:[page:number];created:[];handwriting:[];workshop:[mode:'alphabet'|'notebook']}>()
const store=useStudio()
const heading=ref<HTMLElement>(),view=ref(props.initial),query=ref(''),busy=ref(false),message=ref(''),error=ref(''),removeId=ref('')
const name=ref(''),author=ref(store.state.user.name),showName=ref(false)
const date=new Intl.DateTimeFormat('ru-RU',{dateStyle:'medium',timeStyle:'medium'})
const title=(item:DocumentCopy)=>item.records.document.title.trim()||'Без названия'
const handLabel=(key?:string)=>engine.families[key??'round']?.name??'Пользовательский'
const handName=computed(()=>store.activeSavedHand?.name??handLabel(store.state.handwriting.hand.family))
const order=<T extends {updatedAt:string}>(entries:T[])=>[...entries].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
const matches=(text:string)=>text.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())
const paperLabel=({records:{document:doc}}:DocumentCopy)=>doc.format==='notebook'
  ?doc.notebookLayout==='upright'?'Тетрадь A4':'Тетрадь'
  :doc.format.toUpperCase()
const hands=computed(()=>order(store.library.hands).filter(item=>matches(item.name+' '+item.author)))
const documents=computed(()=>order(store.library.documents).filter(item=>matches(title(item)+' '+item.records.document.text)))
const prints=computed(()=>order(store.library.prints).filter(item=>matches(title(item))))
const empty=computed(()=>!{hands:hands.value,documents:documents.value,prints:prints.value}[view.value].length)
const emptyText={hands:'Сохраните текущий почерк под именем, чтобы вернуться к нему позже.',documents:'Создайте документ, и он появится здесь.',prints:'Здесь появятся страницы после завершения печати и парковки.'}
const sample=computed(()=>{
  const hand={...store.state.handwriting.hand,personalForms:store.activeDrawings}
  const {page}=engine.render('Маша, привет!\nСегодня мы вышли к реке.',hand)
  page.setAttribute('aria-hidden','true')
  return page.outerHTML
})

function select(tab:LibraryView) {
  view.value=tab;query.value='';message.value='';error.value='';removeId.value=''
}
watch(()=>props.initial,async tab=>{
  select(tab)
  await nextTick()
  heading.value?.focus({preventScroll:true})
})
async function run(work:()=>Promise<void>,failure:string) {
  if(busy.value)return
  busy.value=true;error.value='';message.value=''
  try{await work()}catch{error.value=failure}
  finally{busy.value=false}
}
async function startSave(){
  showName.value=true
  await nextTick()
  document.getElementById('library-hand-name')?.focus()
}
function saveHand(){
  if(!name.value.trim())return
  void run(async()=>{
    await store.saveHand(name.value,author.value)
    showName.value=false;name.value='';query.value='';message.value='Почерк сохранён.'
  },'Не удалось сохранить почерк.')
}
function useHand(item:Library['hands']){
  if(props.readOnly)return
  store.activateHand(item.handwriting);message.value=`Применён почерк «${item.name}».`
}
function create(){
  void run(async()=>{await store.newDocument();emit('created')},'Не удалось создать документ.')
}
function openDocument(item:DocumentCopy){
  if(item.id===store.state.document.id){emit('close');return}
  void run(async()=>{await store.openSavedDocument(item.id);emit('opened',0)},'Не удалось открыть документ.')
}
function openPrint(item:PrintCopy){
  void run(async()=>{
    const document={...item.records.document,title:('Копия · '+title(item)).slice(0,100)}
    await store.openDocument({...item.records,document},true)
    emit('opened',item.page-1)
  },'Не удалось создать документ из истории печати.')
}
function remove(id:string){
  void run(async()=>{await store.removeEntry('hands',id);removeId.value='';message.value='Почерк удалён из сохранённых.'},'Не удалось удалить почерк.')
}
onMounted(()=>heading.value?.focus({preventScroll:true}))
</script>

<template>
  <main class="collection" :aria-labelledby="view==='hands'?'hands-title':'documents-title'">
    <div class="collection-heading">
      <header>
        <button class="text-back" :disabled="busy" @click="emit('close')"><Icon name="back"/>К редактору</button>
        <h1 v-if="view==='hands'" id="hands-title" ref="heading" tabindex="-1">Мой почерк</h1>
        <h1 v-else id="documents-title" ref="heading" tabindex="-1">Мои документы</h1>
      </header>
      <button v-if="view==='hands'" class="primary" :disabled="readOnly" @click="emit('handwriting')">Подобрать почерк</button>
      <div v-else class="collection-actions">
        <DocumentFiles v-if="view==='documents'" backup-only/>
        <DocumentFiles :disabled="busy" @opened="emit('opened',0)"/>
        <button class="primary" :disabled="busy" @click="create"><Icon name="page"/>Новый документ</button>
      </div>
    </div>

    <template v-if="view==='hands'">
      <section class="active-hand" aria-labelledby="active-hand-title">
        <div class="hand-summary">
          <p class="meta">Текущий почерк</p>
          <h2 id="active-hand-title">{{handName}}</h2>
          <p v-if="store.activeSavedHand?.author" class="meta">{{store.activeSavedHand.author}}</p>
          <p class="meta">Свои начертания · {{Object.keys(store.state.handwriting.hand.forms).filter(c=>store.state.handwriting.hand.forms[c]?.length).length}}<template v-if="Object.keys(store.state.handwriting.notebook.letters).length"> · Ручные штрихи: {{Object.keys(store.state.handwriting.notebook.letters).length}}</template></p>
          <div class="collection-actions">
            <button class="quiet" :disabled="busy||readOnly" @click="emit('workshop','alphabet')">Буквы и параметры</button>
            <button class="quiet" :disabled="busy||readOnly" @click="emit('workshop','notebook')">Свои штрихи</button>
          </div>
        </div>
        <div class="hand-sheet" aria-hidden="true" v-html="sample"></div>
      </section>
      <section class="collection-tools">
        <h2>Сохранённые почерки</h2>
        <div class="collection-actions">
          <input v-if="store.library.hands.length" v-model="query" type="search" aria-label="Поиск по почеркам" placeholder="Поиск по почеркам">
          <button class="quiet" :disabled="busy||showName" @click="startSave">Сохранить текущий</button>
        </div>
      </section>
      <form v-if="showName" class="name-form" @submit.prevent="saveHand">
        <label>Название<input id="library-hand-name" v-model="name" required maxlength="60" placeholder="Для конспектов"></label>
        <label>Автор<input v-model="author" maxlength="60" placeholder="Имя, если нужно"></label>
        <div class="collection-actions"><button class="quiet" type="button" :disabled="busy" @click="showName=false">Отмена</button><button class="primary" :disabled="busy||!name.trim()">Сохранить</button></div>
      </form>
    </template>
    <template v-else>
      <LocalLibrary v-if="view==='documents'"/>
      <div class="document-tools">
        <div class="collection-tabs" role="group" aria-label="Раздел документов">
          <button :aria-pressed="view==='documents'" :disabled="busy" @click="select('documents')">Недавние</button>
          <button :aria-pressed="view==='prints'" :disabled="busy" @click="select('prints')">История печати</button>
        </div>
        <input v-model="query" type="search" aria-label="Поиск по документам" placeholder="Поиск по документам">
      </div>
    </template>
    <p v-if="view==='prints'&&!empty" class="meta">«Открыть копию» создаст отдельный документ и откроет нужную страницу. Печать запускается вручную.</p>
    <p v-if="message" class="meta" role="status">{{message}}</p>
    <p v-if="error||store.documentSaveError||store.saveError" class="warning" role="alert">{{error||store.documentSaveError||store.saveError}}</p>
    <div v-if="empty" class="collection-empty">
      <template v-if="query.trim()">
        <span role="status">По этому запросу ничего нет.</span>
        <button class="link-btn" @click="query=''">Сбросить поиск</button>
      </template>
      <template v-else>
        <Icon :name="view==='prints'?'plot':view==='hands'?'pen':'page'"/>
        {{emptyText[view]}}
        <button v-if="view==='prints'" class="link-btn" @click="emit('close')">Вернуться к документу</button>
      </template>
    </div>

    <Transition name="collection-change" mode="out-in">
      <ul :key="view" class="collection-entries" :class="{tiles:view==='documents'}">
        <li v-for="item in view==='hands'?hands:[]" :key="item.id" class="entry">
          <div class="entry-text"><strong>{{item.name}}</strong><small>{{[item.author,handLabel(item.handwriting.hand.family)].filter(Boolean).join(' · ')}}</small></div>
          <div class="collection-actions">
            <button class="quiet" :disabled="busy||readOnly||store.activeSavedHand?.id===item.id" @click="useHand(item)">{{store.activeSavedHand?.id===item.id?'Выбран':'Применить'}}</button>
            <button v-if="removeId!==item.id" class="danger-btn" :disabled="busy" @click="removeId=item.id"><Icon name="trash"/>Удалить…</button>
            <template v-else><button class="quiet" :disabled="busy" @click="removeId=''">Отмена</button><button class="danger-btn" :disabled="busy" @click="remove(item.id)"><Icon name="trash"/>Удалить {{item.name}}</button></template>
          </div>
        </li>
        <li v-for="item in view==='documents'?documents:[]" :key="item.id">
          <button class="document-tile" :aria-current="item.id===store.state.document.id?'true':undefined" :disabled="busy" @click="openDocument(item)">
            <DocumentSample :records="item.records"/>
            <span class="tile-footer">
              <strong>{{title(item)}}</strong>
              <small><b v-if="item.id===store.state.document.id">Открыт · </b>{{paperLabel(item)}} · {{date.format(new Date(item.updatedAt))}}</small>
            </span>
          </button>
        </li>
        <li v-for="item in view==='prints'?prints:[]" :key="item.id" class="entry">
          <div class="entry-text"><strong>{{title(item)}}</strong>
            <small>Страница {{item.page}} из {{item.pages}} · <template v-if="item.elapsedSeconds">{{Math.floor(item.elapsedSeconds/60)}} мин {{item.elapsedSeconds%60}} с · </template>{{date.format(new Date(item.updatedAt))}}</small>
          </div>
          <span class="print-kind" :class="{simulated:item.simulated,incomplete:item.incomplete}">{{item.incomplete?'Не завершена':item.simulated?'Симуляция':'Напечатано'}}</span>
          <button class="quiet" :disabled="busy" @click="openPrint(item)">Открыть копию</button>
        </li>
      </ul>
    </Transition>
  </main>
</template>

<style scoped>
.collection {width:min(1040px,calc(100% - clamp(28px,7vw,96px)));margin:clamp(24px,5vw,56px) auto 48px}
.collection-heading {display:flex;justify-content:space-between;align-items:end;gap:14px;flex-wrap:wrap;margin-bottom:24px}
.collection-heading h1 {font-size:clamp(1.55rem,3vw,2.15rem);line-height:1.1;letter-spacing:-.045em}
.collection-heading h1:focus {outline:none}
.text-back {display:inline-flex;gap:4px;align-items:center;padding:4px 0;margin-bottom:12px;color:var(--muted);font-size:.86rem}
.text-back:hover {color:var(--accent)}
.text-back .icon {width:.9rem;height:.9rem}
.active-hand {display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:19px;align-items:center;border:1px solid var(--line);border-radius:18px;background:var(--surface);padding:clamp(16px,4vw,28px);margin-bottom:26px}
.hand-summary {display:grid;gap:7px}
.hand-summary h2 {font-size:1.4rem;overflow-wrap:anywhere}
.hand-summary .collection-actions {margin-top:7px}
.hand-sheet {border-radius:11px;padding:4px 10px;background:#fbfcfa;min-height:108px;display:grid;place-items:center}
.hand-sheet :deep(svg) {display:block;width:100%;max-width:410px;height:auto}
.collection-actions,.collection-tools,.document-tools,.collection-tabs,.entry {display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.collection-tools,.document-tools,.entry {justify-content:space-between}
.collection-tools,.document-tools,.name-form,.collection>p {margin-bottom:16px}
.document-tools {border-bottom:1px solid var(--line);padding-bottom:8px}
.collection-tabs button {min-height:42px;padding:6px 11px;border-bottom:2px solid transparent;color:var(--muted);font-weight:600}
.collection-tabs [aria-pressed=true] {border-color:var(--accent);color:var(--accent)}
.collection input {padding:8px 12px;min-height:41px;max-width:100%}
.name-form {display:flex;gap:10px;align-items:end;flex-wrap:wrap;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
.name-form label {display:grid;gap:4px;flex:1 1 140px;font-size:.86rem}
.collection-empty {display:grid;justify-items:center;gap:10px;color:var(--muted);padding:36px 18px;background:var(--surface);border:1px dashed var(--line);border-radius:14px;text-align:center}
.collection-empty .icon {width:32px;height:32px;color:var(--accent)}
.print-kind {padding:4px 9px;border-radius:6px;font-size:.82rem;color:var(--accent);background:var(--tint);font-weight:600}
.print-kind.incomplete {background:var(--board);color:var(--danger,#ac4427)}
.print-kind.simulated {background:var(--board);color:var(--muted)}
.entry-text {margin-right:auto}
.collection-entries {list-style:none;margin:0;padding:0;display:grid;gap:10px}
.entry {border:1px solid var(--line);padding:14px;border-radius:12px;background:var(--surface)}
.entry-text,.tile-footer {display:grid;gap:4px;min-width:0;overflow-wrap:anywhere}
.entry-text small,.tile-footer small {color:var(--muted);font-size:.78rem}
.tiles {grid-template-columns:repeat(auto-fill,minmax(min(255px,100%),1fr));gap:14px}
.document-tile {display:grid;grid-template-rows:auto 1fr;width:100%;height:100%;align-content:start;padding:0;text-align:left;overflow:hidden;border:1px solid var(--line);border-radius:13px;background:var(--surface)}
.document-tile:hover {border-color:var(--accent);filter:none}
.document-tile[aria-current] {border-color:var(--accent)}
.tile-footer {padding:13px 15px;align-content:start}
.tile-footer b {color:var(--accent)}
.collection-change-enter-active,.collection-change-leave-active {transition:opacity .13s ease,transform .13s ease}
.collection-change-enter-from,.collection-change-leave-to {opacity:0;transform:translateY(4px)}
@media(max-width:620px) {.active-hand {grid-template-columns:1fr}.document-tools input {width:100%}}
@media(prefers-reduced-motion:reduce) {.collection-change-enter-active,.collection-change-leave-active {transition:none}}
</style>

