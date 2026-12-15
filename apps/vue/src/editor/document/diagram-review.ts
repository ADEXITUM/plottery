import {layoutDiagram} from '../lecture'
export interface Draft {nodes:string[];edges:[number,number][]}

export function parseDiagram(text:string):Draft{
  const invalid=Error('Не удалось разобрать схему. Выделите только узлы и стрелки или оставьте обводку.')
  let draft
  try{draft=JSON.parse(text.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''))}
  catch{throw invalid}
  const {nodes,edges}=draft??{}
  if(!Array.isArray(nodes)||nodes.length<2||nodes.length>9||
    !nodes.every(label=>typeof label==='string'&&label.trim()&&label.length<=42&&!/[\r\n]/.test(label))||
    !Array.isArray(edges)||!edges.length||edges.length>12||!edges.every(pair=>Array.isArray(pair)&&pair.length===2&&
      pair.every(i=>Number.isInteger(i)&&i>0&&i<=nodes.length)))throw invalid
  return {nodes,edges}
}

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

export async function prepareCrop(url:string){
  const image=new Image()
  image.src=url
  await image.decode()
  const canvas=document.createElement('canvas')
  for(let side=768;side>=256;side-=128){
    const ratio=Math.min(1,side/Math.max(image.width,image.height))
    canvas.width=Math.max(1,Math.round(image.width*ratio))
    canvas.height=Math.max(1,Math.round(image.height*ratio))
    canvas.getContext('2d')!.drawImage(image,0,0,canvas.width,canvas.height)
    const crop=canvas.toDataURL()
    if(crop.length<=600000)return crop
  }
  throw Error('Выберите меньшую область.')
}
