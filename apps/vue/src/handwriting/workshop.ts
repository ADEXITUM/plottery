import {computed,ref,shallowRef} from 'vue'
import type {Hand,Notebook,Records} from '../data/model'
import {engine} from './engine'
import {axes} from './fit'

// The caller owns the initial snapshot and decides when and where to persist the result.
export function useWorkshop(original:Records['handwriting'],source:string){
  const letter=ref(Array.from(source.normalize('NFC')).find(c=>/[а-яёa-z]/i.test(c))??'а')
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
  const record=computed(()=>{
    const hand={...draft.value}
    if(JSON.stringify(hand)!==JSON.stringify(original.hand)||Object.keys(edits.value).length||
      libraryOnly.value.join()!==(original.libraryOnly??[]).join())delete hand.review
    return {...original,hand,notebook:{...original.notebook,letters:lines.value},libraryOnly:libraryOnly.value}
  })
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
  return {base,draft,letter,drawings,lines,newHand,connected,record,chooseBasis,chooseLetter,
    changeNodes,resetAxes,faster,restore,canRestore}
}
