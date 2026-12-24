import { computed, nextTick, reactive, ref, shallowReactive, watch } from 'vue'
import { defineStore } from 'pinia'
import { blankState, migrateHandwriting, migrateLibraryEntries, type Library, type Records } from './model'
import { ids, localRepository, type Repository } from './repository'

export function snapshot<T>(value:T):T {return JSON.parse(JSON.stringify(value))}

function replaceRecord<T extends object>(record:T,value:T) {
  for(const key of Object.keys(record))Reflect.deleteProperty(record,key)
  Object.assign(record,value)
}
function sameValue(left:unknown,right:unknown):boolean {
  if(left===right)return true
  if(!left||!right||typeof left!=='object'||typeof right!=='object'||Array.isArray(left)!==Array.isArray(right))return false
  const a=left as Record<string,unknown>,b=right as Record<string,unknown>
  const keys=Object.keys(a).filter(key=>a[key]!==undefined)
  return keys.length===Object.keys(b).filter(key=>b[key]!==undefined).length
    &&keys.every(key=>Object.hasOwn(b,key)&&sameValue(a[key],b[key]))
}

export function personalForms(handwriting:Records['handwriting'],drawings=window.PocherkStrokes.compile(handwriting.notebook.letters,handwriting.notebook.connected)){
  const forms={...drawings}
  for(const char of handwriting.libraryOnly??[])delete forms[char]
  return forms
}

export const useStudio = defineStore('studio',()=>{
  const state=reactive(blankState())
  const drawings=computed(()=>window.PocherkStrokes.compile(state.handwriting.notebook.letters,state.handwriting.notebook.connected))
  const activeDrawings=computed(()=>personalForms(state.handwriting,drawings.value))
  const saveError=ref(''), documentSaveError=ref(''), ready=ref(false), documentSaving=ref(false)
  const library:{[K in keyof Library]:Library[K][]}=shallowReactive({hands:[],documents:[],prints:[]})
  function matchingHand({hand,notebook,libraryOnly,savedId}:Records['handwriting']) {
    return library.hands.reduce<Library['hands']|undefined>((active,item)=>{
      const saved=item.handwriting
      if((active&&(active.id===savedId||item.id!==savedId&&active.updatedAt>item.updatedAt))||!sameValue(saved.hand,hand)||
        !sameValue(saved.libraryOnly??[],libraryOnly??[])||!sameValue(saved.notebook,notebook))return active
      return item
    },undefined)
  }
  const activeSavedHand=computed(()=>matchingHand(state.handwriting))
  let repository:Repository=localRepository
  let tail=Promise.resolve()
  let saveTimer:ReturnType<typeof setTimeout>|undefined
  let saveRevision=0
  let replacing=false
  let documentsLoaded=false
  const failedWrites=new Set<keyof Records>()
  const writeFailure='Не удалось записать изменения в локальное хранилище.'
  const keys=Object.keys(ids) as (keyof Records)[]
  async function start(adapter:Repository=localRepository,transfer?:Records['handwriting']) {
    if(ready.value) return
    repository=adapter
    let missingDocument=false
    const modified:Partial<Record<keyof Records,number>>={}
    await Promise.all([...keys.map(async kind=>{
      try {
        const loaded=await repository.load(kind,ids[kind])
        if(kind==='document'){
          missingDocument=!!loaded.missing
          delete state.document.handwritingPercent
        }
        Object.assign(state[kind],loaded.value)
        if(kind==='handwriting')migrateHandwriting(state.handwriting)
        if(loaded.updatedAt)modified[kind]=Date.parse(loaded.updatedAt)
      }
      catch { saveError.value='Не удалось прочитать сохранение. Доступна работа в текущем сеансе.' }
      // Preserve edit order even when IndexedDB commits slowly.
      watch(()=>state[kind],value=>{
        if(replacing)return
        const saved=snapshot(value)
        tail=tail.then(async()=>{
          try{
            await repository.save(kind,ids[kind],saved)
            failedWrites.delete(kind)
            if(!failedWrites.size&&saveError.value===writeFailure)saveError.value=''
          }catch{
            failedWrites.add(kind)
            saveError.value=writeFailure
            // The library is now the only writable copy. Queue it immediately,
            // without waiting on the same promise chain from inside the write.
            if(kind!=='user'&&saveTimer!==undefined)void syncDocument().catch(()=>{})
          }
        })
      },{deep:true})
    }),loadLibrary()])
    // A failed draft write can leave a newer copy in IndexedDB. Reconcile
    // before the first sync, keeping any more recent edits in the other slot.
    const copy=library.documents.find(item=>item.id===state.document.id)
    if(copy){
      const saved=Date.parse(copy.updatedAt)
      for(const kind of ['document','handwriting'] as const){
        if(saved>(modified[kind]??0)&&!sameValue(state[kind],copy.records[kind])){
          replaceRecord(state[kind],snapshot(copy.records[kind]))
        }
      }
      state.document.id=copy.id
    }
    if(!state.document.id) {
      const previous=library.documents.find(entry=>sameDocument(entry.records,state))
      state.document.id=previous?.id??crypto.randomUUID()
    }
    // Only a confirmed empty profile starts from the built-in example.
    // replaceWorking saves it before switching to a separate, editable sheet.
    const first=missingDocument&&documentsLoaded&&!library.documents.length
    if(first||transfer){
      try{
        if(saveError.value)throw Error(saveError.value)
        await newDocument(transfer)
      }catch{
        if(first)replaceRecord(state.document,emptyDocument())
        saveError.value=transfer?'Не удалось создать новую работу. Почерк остался в пробе. Проверьте свободное место.':'Не удалось сохранить новый документ. Скачайте копию перед закрытием.'
      }
    }else await syncDocument().catch(()=>{})
    watch([()=>state.document,()=>state.handwriting],()=>{
      if(replacing)return
      clearTimeout(saveTimer)
      saveRevision++
      documentSaving.value=true
      saveTimer=setTimeout(()=>{
        void syncDocument().catch(()=>{})
      },250)
    },{deep:true})
    ready.value=true
  }
  async function loadLibrary() {
    await Promise.all((['hands','documents','prints'] as const).map(async kind=>{
      try{
        const entries=await repository.list(kind)
        if(kind!=='prints')migrateLibraryEntries(entries)
        Object.assign(library,{[kind]:entries})
        if(kind==='documents')documentsLoaded=true
      }catch{saveError.value='Не удалось прочитать библиотеку.'}
    }))
  }
  async function saveEntry<K extends keyof Library>(kind:K,value:Library[K]) {
    const entry=snapshot(value)
    await repository.put(kind,entry)
    updateLibrary(kind,entry)
  }
  function updateLibrary<K extends keyof Library>(kind:K,entry:Library[K]) {
    const items=[...library[kind]],at=items.findIndex(item=>item.id===entry.id)
    if(at<0)items.push(entry)
    else items.splice(at,1,entry)
    Object.assign(library,{[kind]:items})
  }
  async function removeEntry<K extends keyof Library>(kind:K,id:string) {
    await repository.remove(kind,id)
    Object.assign(library,{[kind]:library[kind].filter(item=>item.id!==id)})
  }
  async function saveHand(name:string,author:string,value:Records['handwriting'],id:string=crypto.randomUUID()) {
    const {savedId:_,...handwriting}=value
    await saveEntry('hands',{id,name:name.trim(),author:author.trim(),updatedAt:new Date().toISOString(),handwriting})
    return id
  }
  function activateHand(handwriting:Records['handwriting']) {
    replaceRecord(state.handwriting,snapshot(handwriting))
  }
  function restoreWork(work:Pick<Records,'document'|'handwriting'>) {
    replaceRecord(state.document,snapshot(work.document))
    activateHand(work.handwriting)
  }
  function sameDocument(left:Records,right:Records) {
    const {id:leftId,...leftDocument}=left.document
    const {id:rightId,...rightDocument}=right.document
    return sameValue(leftDocument,rightDocument)&&sameValue(left.handwriting,right.handwriting)
  }
  async function syncDocument() {
    clearTimeout(saveTimer);saveTimer=undefined
    const records=snapshot(state),id=records.document.id
    if(!id)return
    const revision=++saveRevision
    documentSaving.value=true
    const confirmed=tail.then(async()=>{
      const entry=documentUpdate(id,records)
      if(entry)await saveEntry('documents',entry)
    })
    tail=confirmed.catch(()=>{})
    try {
      await confirmed
      if(revision===saveRevision)documentSaveError.value=''
    } catch(error) {
      if(revision===saveRevision)documentSaveError.value='Не удалось сохранить изменения в «Моих документах».'
      throw error
    } finally {if(revision===saveRevision)documentSaving.value=false}
  }
  function documentUpdate(id:string,records:Records) {
    // A missing index after a read failure is not an empty library.
    if(!documentsLoaded)throw Error('Не удалось прочитать библиотеку.')
    const previous=library.documents.find(entry=>entry.id===id)
    if(!previous||!sameDocument(previous.records,records)||previous.records.document.id!==id)
      return {id,updatedAt:new Date().toISOString(),records}
  }
  async function replaceWorking(next:Records) {
    replacing=true
    await nextTick()
    try {
      await syncDocument()
      const confirmed=tail.then(async()=>{
        const entry=next.document.id?documentUpdate(next.document.id,next):undefined
        await repository.replace(next,entry)
        if(entry)updateLibrary('documents',entry)
      })
      tail=confirmed.catch(()=>{})
      await confirmed
      for(const kind of keys)replaceRecord(state[kind],next[kind])
      await nextTick()
      failedWrites.clear()
      saveError.value=''
    } finally {replacing=false}
  }
  function workingRecords(records:Records,fromLibrary:boolean) {
    const notebooks=new Map(state.user.notebooks?.map(p=>[p.id,p]))
    for(const p of records.user.notebooks??[])if(!fromLibrary||!notebooks.has(p.id))notebooks.set(p.id,p)
    const copy=snapshot({...records,user:{...state.user,bed:fromLibrary?state.user.bed:records.user.bed??state.user.bed,notebooks:[...notebooks.values()]}})
    migrateHandwriting(copy.handwriting)
    return copy
  }
  async function openDocument(records:Records,fromLibrary=false) {
    const next=workingRecords(records,fromLibrary)
    next.document.id=crypto.randomUUID()
    await replaceWorking(next)
  }
  async function openSavedDocument(id:string) {
    const entry=library.documents.find(item=>item.id===id)
    if(!entry)throw Error('Документ не найден.')
    if(state.document.id===id)return
    const next=workingRecords(entry.records,true)
    next.document.id=id
    await replaceWorking(next)
  }
  function emptyDocument(){
    return {...blankState().document,id:crypto.randomUUID(),title:'',text:''}
  }
  async function newDocument(handwriting=state.handwriting) {
    await replaceWorking(snapshot({...state,document:emptyDocument(),handwriting}))
  }
  return {state,drawings,activeDrawings,activeSavedHand,matchingHand,library,saveError,documentSaveError,documentSaving,ready,start,openDocument,openSavedDocument,newDocument,saveHand,activateHand,restoreWork,syncDocument,saveEntry,removeEntry}
})
