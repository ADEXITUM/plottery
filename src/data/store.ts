import { computed, reactive, ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { blankState, type Records } from './model'
import { ids, localRepository, type Repository } from './repository'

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
      try { Object.assign(state[kind],await repository.load(kind,ids[kind])) }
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
  return {state,drawings,activeDrawings,saveError,ready,start}
})
