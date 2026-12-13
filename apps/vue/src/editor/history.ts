import {computed,shallowRef} from 'vue'

export function createEditHistory<T>(limit=60,typingGap=650) {
  const past=shallowRef<T[]>([]),future=shallowRef<T[]>([])
  let current:T,group='',changedAt=0
  function reset(value:T) {
    current=value;past.value=[];future.value=[];group=''
  }
  function push(value:T,nextGroup='',now=Date.now()) {
    if(!nextGroup||group!==nextGroup||now-changedAt>typingGap)
      past.value=[...past.value,current].slice(-limit)
    current=value;group=nextGroup;changedAt=now;future.value=[]
  }
  function undo() {
    if(!past.value.length)return
    future.value=[current,...future.value]
    current=past.value.at(-1)!;past.value=past.value.slice(0,-1);group=''
    return current
  }
  function redo() {
    if(!future.value.length)return
    past.value=[...past.value,current]
    current=future.value[0];future.value=future.value.slice(1);group=''
    return current
  }
  return {reset,push,undo,redo,canUndo:computed(()=>!!past.value.length),canRedo:computed(()=>!!future.value.length)}
}
