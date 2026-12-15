import {layoutDiagram} from '../lecture'
export interface Draft {nodes:string[];edges:[number,number][]}

// Keep accepted diagrams in saved import queues usable after the trial.
export function toDiagram(draft:Draft,after=0){
  const nodes=draft.nodes.map(label=>({id:crypto.randomUUID(),x:0,y:0,label:label.trim()}))
  if(nodes.some(n=>!n.label))throw Error('Заполните все подписи.')
  const seen=new Set<string>()
  const edges=draft.edges.map(([from,to])=>{
    if(from===to||seen.has(from+'-'+to))throw Error('Уберите повторяющиеся стрелки и связи узла с самим собой.')
    seen.add(from+'-'+to)
    return {id:crypto.randomUUID(),from:nodes[from-1].id,to:nodes[to-1].id,arrow:true}
  })
  if(nodes.some(n=>!edges.some(e=>e.from===n.id||e.to===n.id)))throw Error('Проверьте узлы без связей.')
  return layoutDiagram(nodes,edges,'TD',after)
}
