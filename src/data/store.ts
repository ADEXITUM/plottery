import { computed, reactive, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { blankState, type Records } from './model'
import { ids, installLocalDocument, localRepository, type Repository } from './repository'

function replaceRecord<T extends object>(record:T,value:T) {
  for(const key of Object.keys(record))Reflect.deleteProperty(record,key)
  Object.assign(record,value)
}

export const useStudio = defineStore('studio',()=>{
  const state=reactive(blankState())
  const drawings=computed(()=>window.PocherkStrokes.compile(state.handwriting.notebook.letters))
  const activeDrawings=computed(()=>{
    const forms={...drawings.value}
    for(const char of state.handwriting.libraryOnly??[]) delete forms[char]
    return forms
  })
  const saveError=ref(''), ready=ref(false)
  const keys=Object.keys(ids) as (keyof Records)[]
  async function start(repository:Repository=localRepository) {
    if(ready.value) return
    await Promise.all(keys.map(async kind=>{
      try {
        const loaded=await repository.load(kind,ids[kind])
        if(kind==='document')delete state.document.handwritingPercent
        Object.assign(state[kind],loaded)
      }
      catch { saveError.value='Не удалось прочитать сохранение. Доступна работа в текущем сеансе.' }
      // Capture each snapshot before the request. Remote writes for one record
      // must reach the server in edit order, even on a slow connection.
      let tail=Promise.resolve()
      watch(()=>state[kind],value=>{
        const snapshot=JSON.parse(JSON.stringify(value))
        tail=tail.then(()=>repository.save(kind,ids[kind],snapshot)).catch(()=>{
          saveError.value='Изменения есть в этом сеансе. Сохранить их в хранилище не удалось.'
        })
      },{deep:true})
    }))
    ready.value=true
  }
  function openDocument(records:Records) {
    const notebooks=new Map(state.user.notebooks?.map(p=>[p.id,p]))
    for(const p of records.user.notebooks??[])notebooks.set(p.id,p)
    const next={...records,user:{...records.user,notebooks:[...notebooks.values()]}}
    installLocalDocument(next)
    for(const kind of keys)replaceRecord(state[kind],next[kind])
    saveError.value=''
  }
  function newDocument() {
    const document={...blankState().document,title:'',text:''}
    installLocalDocument({...state,document})
    replaceRecord(state.document,document)
    saveError.value=''
  }
  return {state,drawings,activeDrawings,saveError,ready,start,openDocument,newDocument}
})
