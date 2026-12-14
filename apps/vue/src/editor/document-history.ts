import {nextTick,onBeforeUnmount,onMounted,watch,type Ref} from 'vue'
import {useStudio} from '../data/store'
import type {Records} from '../data/model'
import {editText} from '../data/paragraphs'
import {createEditHistory} from './history'

type Caret={start:number;end:number;head:number}
type HistoryPoint={work:Pick<Records,'document'|'handwriting'>;page:number;caret:Caret}

export function useDocumentHistory(current:Ref<number>,range:Ref<Caret>,ui:{
  active:()=>boolean
  restorePage:(page:number)=>void
  restoreRange:(anchor:number,head:number)=>void
}){
  const store=useStudio(),doc=store.state.document,handwriting=store.state.handwriting
  const history=createEditHistory<HistoryPoint>()
  const {canUndo,canRedo}=history
  let historyId:string|undefined,historyState='',historyGroup='',restoring=false
  watch([()=>store.ready,()=>doc,()=>handwriting],()=>{
    if(!store.ready||restoring)return
    const state=JSON.stringify({document:doc,handwriting})
    if(historyId===doc.id&&state===historyState){historyGroup='';return}
    const point:HistoryPoint={work:JSON.parse(state),page:current.value,caret:{...range.value}}
    if(historyId!==doc.id||!historyState)history.reset(point)
    else history.push(point,historyGroup)
    historyId=doc.id;historyState=state;historyGroup=''
  },{deep:true,flush:'post',immediate:true})
  function changeText(text:string,inputType:string,afterFigures:boolean) {
    historyGroup=['insertText','deleteContentBackward','deleteContentForward'].includes(inputType)?inputType:''
    editText(doc,text,afterFigures)
  }
  function separateEdit(){historyGroup=''}
  async function navigateHistory(redo=false) {
    if(!ui.active()||restoring)return
    const point=redo?history.redo():history.undo()
    if(!point)return
    const writing=document.activeElement?.id==='phrase'
    restoring=true;historyGroup='';historyState=JSON.stringify(point.work)
    try {
      store.restoreWork(point.work)
      ui.restorePage(point.page)
      await nextTick()
      if(writing){
        const {start,end,head}=point.caret
        ui.restoreRange(head===start?end:start,head)
      }
    } finally {restoring=false}
  }
  function editorShortcut(event:KeyboardEvent) {
    if(!store.ready||!ui.active()||event.defaultPrevented||event.isComposing||
      document.querySelector('dialog[open]')||event.altKey||!(event.ctrlKey||event.metaKey))return
    const target=event.target
    if(target instanceof Element&&!target.matches('#phrase,.work-title')&&target.closest('input,textarea,[contenteditable=true]'))return
    const key=event.key.toLowerCase(),z=key==='z'||event.code==='KeyZ',y=key==='y'||event.code==='KeyY'
    if(!z&&!y)return
    event.preventDefault()
    void navigateHistory(y||event.shiftKey)
  }
  onMounted(()=>document.addEventListener('keydown',editorShortcut))
  onBeforeUnmount(()=>document.removeEventListener('keydown',editorShortcut))
  return {changeText,separateEdit,navigateHistory,canUndo,canRedo}
}
