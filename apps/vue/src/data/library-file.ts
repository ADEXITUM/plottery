import {typeset} from '../rendering/pages'
import {savedRenderHand} from '../handwriting/engine'
import {validateRecords} from './document-file'
import {migrateHandwriting,migrateLibraryEntries,type Library,type Records} from './model'
import {collections,transaction,writeDrafts} from './repository'
import {originalId,type Original} from './originals'

type Entries={[K in keyof Library]:Library[K][]}
interface Index extends Entries {
  current:Records
  originals:(Omit<Original,'blob'>&{size:number;type:string})[]
}
const magic='PLOTTERY-LIBRARY/1'
const invalid=()=>Error('Архив повреждён или создан в другой версии Plottery.')
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)

async function readLibrary(){
  const entries:Entries & {originals:Original[]}={documents:[],prints:[],hands:[],originals:[]}
  const kinds=[...collections,'originals'] as const
  await transaction([...kinds],'readonly',tx=>{
    for(const kind of kinds){
      const request=tx.objectStore(kind).getAll()
      request.onsuccess=()=>{entries[kind]=request.result}
    }
  })
  migrateLibraryEntries(entries.hands)
  migrateLibraryEntries(entries.documents)
  return entries
}

// Length-prefixed UTF-8 metadata followed by unmodified image bytes. No
// base64 expansion or executable paths in the archive.
export async function libraryFile(current:Records){
  const {originals,...entries}=await readLibrary()
  const index:Index={current,...entries,originals:originals.map(({id,name,blob,recipe})=>({id,name,recipe,type:blob.type,size:blob.size}))}
  const body=new Blob([JSON.stringify(index)])
  const header=[magic,body.size,await originalId(body),''].join('\n')
  return new Blob([header,body,...originals.map(o=>o.blob)],{type:'application/octet-stream'})
}

async function decode(file:Blob){
  const [tag,length,hash]=(await file.slice(0,128).text()).split('\n')
  const header=[tag,length,hash,''].join('\n')
  let offset=header.length+Number(length)
  if(tag!==magic||!/^\d+$/.test(length)||!Number.isSafeInteger(offset)||offset>file.size)throw invalid()
  const data=file.slice(header.length,offset)
  if(await originalId(data)!==hash)throw invalid()
  const index:Index=JSON.parse(await data.text(),(key,value)=>{
    if(['__proto__','constructor','prototype'].includes(key))throw invalid()
    return value
  })
  index.current=validateRecords(index.current)
  migrateHandwriting(index.current.handwriting)
  typeset(index.current.document,savedRenderHand(index.current.handwriting),index.current.user.bed)
  for(const kind of [...collections,'originals'] as const){
    if(!Array.isArray(index[kind]))throw invalid()
    const seen=new Set()
    for(const entry of index[kind]){
      if(typeof entry?.id!=='string'||!entry.id||seen.has(entry.id))throw invalid()
      seen.add(entry.id)
    }
  }
  for(const doc of [...index.documents,...index.prints]){
    if(typeof doc.updatedAt!=='string'||!Number.isFinite(Date.parse(doc.updatedAt)))throw invalid()
    doc.records=validateRecords(doc.records)
  }
  if(!index.documents.some(d=>d.id===index.current.document.id))throw invalid()
  for(const item of index.hands){
    if(typeof item.updatedAt!=='string'||!Number.isFinite(Date.parse(item.updatedAt))||typeof item.name!=='string'||typeof item.author!=='string')throw invalid()
    validateRecords({...index.current,handwriting:item.handwriting})
  }
  migrateLibraryEntries(index.hands)
  migrateLibraryEntries(index.documents)
  for(const item of index.prints){
    if(!Number.isSafeInteger(item.page)||!Number.isSafeInteger(item.pages)||item.page<1||item.page>item.pages||
      typeof item.simulated!=='boolean'||(item.incomplete!==undefined&&typeof item.incomplete!=='boolean')||!/^([0-9a-f]{64})$/.test(item.digest))throw invalid()
  }
  const originals:Original[]=[]
  for(const {id,name,size,type,recipe} of index.originals){
    if(typeof name!=='string'||typeof type!=='string'||!Number.isSafeInteger(size)||size<1||offset+size>file.size)throw invalid()
    const blob=file.slice(offset,offset+size,type)
    if(await originalId(blob)!==id)throw invalid()
    originals.push({id,name,blob,recipe})
    offset+=size
  }
  if(offset!==file.size)throw invalid()
  return {index,originals}
}

export async function previewLibrary(file:Blob,local:Records){
  const {index,originals}=await decode(file)
  const existing=await readLibrary()
  const incoming:Entries={documents:[],hands:[],prints:[]}
  let conflicts=0
  const notebooks=new Map(local.user.notebooks?.map(item=>[item.id,item]))
  const renamed=new Map<string,string>()
  for(const profile of index.current.user.notebooks??[]){
    const previous=notebooks.get(profile.id)
    if(previous&&!same(previous,profile)){
      conflicts++
      const id=crypto.randomUUID()
      renamed.set(profile.id,id)
      notebooks.set(id,{...profile,id,name:profile.name+' (копия)'})
    }else notebooks.set(profile.id,profile)
  }
  function remapPaper(records:Records){
    const id=records.document.notebookProfileId
    if(id&&renamed.has(id))records.document.notebookProfileId=renamed.get(id)
    for(const profile of records.user.notebooks??[])profile.id=renamed.get(profile.id)??profile.id
  }
  remapPaper(index.current)
  const documents=new Map<string,string>()
  const handIds=new Map<string,string>()
  function remapHand(records:Records){
    const id=records.handwriting.savedId
    if(id&&handIds.has(id))records.handwriting.savedId=handIds.get(id)
  }
  function merge<K extends keyof Library>(kind:K,entries:Library[K][]){
    const saved=new Map(existing[kind].map(entry=>[entry.id,entry]))
    for(const entry of entries){
      const old=saved.get(entry.id)
      if(old&&same(old,entry))continue
      if('records' in entry)remapPaper(entry.records)
      if(old){
        conflicts++
        const id=crypto.randomUUID()
        if(kind==='documents')documents.set(entry.id,id)
        if(kind==='hands')handIds.set(entry.id,id)
        entry.id=id
      }
      if('records' in entry){
        remapHand(entry.records)
        const doc=entry.records.document
        if(kind==='documents')doc.id=entry.id
        else if(doc.id)doc.id=documents.get(doc.id)??doc.id
      }
      incoming[kind].push(entry)
    }
  }
  merge('hands',index.hands);merge('documents',index.documents);merge('prints',index.prints)
  remapHand(index.current)
  const doc=index.current.document
  if(doc.id)doc.id=documents.get(doc.id)??doc.id
  const ids=new Set(existing.originals.map(item=>item.id))
  const images=originals.filter(item=>!ids.has(item.id))
  return {
    title:doc.title||'Без названия',conflicts,images:images.length,
    documents:incoming.documents.length,prints:incoming.prints.length,hands:incoming.hands.length,
    async install(profile:boolean){
      const user={...(profile?index.current.user:local.user),notebooks:[...notebooks.values()]}
      await transaction([...collections,'originals','drafts'],'readwrite',tx=>{
        // add() also guards against a collision with a concurrent import.
        for(const kind of collections)for(const entry of incoming[kind])tx.objectStore(kind).add(entry)
        for(const image of images)tx.objectStore('originals').add(image)
        writeDrafts(tx,{...index.current,user})
      })
    }
  }
}
