import {migrateBed,type NotebookProfile,type Records} from './model'

const format='plottery-document'
export function documentFile(records:Records) {
  return new Blob([JSON.stringify({format,version:1,records})],{type:'application/json'})
}

export function readDocumentFile(text:string):Records {
  const file=JSON.parse(text,(key,value)=>{
    if(['__proto__','constructor','prototype'].includes(key))throw Error('Недопустимое поле файла.')
    return value
  })
  if(file?.format!==format||file.version!==1)throw Error('Выберите документ .plottery-doc.json. Файл задания содержит только штрихи для плоттера.')
  return validateRecords(file.records)
}

export function validateRecords(records:Records):Records {
  const {user,handwriting:h}=records??{}
  const doc=records?.document as Records['document'] & {math?:Records['document']['blocks']}
  if(!doc||typeof doc.title!=='string'||typeof doc.text!=='string'||!['a4','a5','notebook'].includes(doc.format)||
    !['portrait','landscape'].includes(doc.orientation)||!Array.isArray(doc.blocks??doc.math)||
    !h?.hand?.forms||!Array.isArray(h.hand.locked)||!h.notebook?.letters||typeof h.notebook.text!=='string'||!h.passages||
    !user||typeof user.name!=='string'||!['apricot','tide'].includes(user.theme)||
    (user.notebooks!==undefined&&(!Array.isArray(user.notebooks)||user.notebooks.some((p:NotebookProfile)=>!p?.paper||typeof p.id!=='string'||typeof p.name!=='string'))))
    throw Error('Файл повреждён. Проверьте документ, почерк и профили тетрадей.')
  const {math,blocks,...fields}=doc
  if(user.bed)user.bed=migrateBed(user.bed)
  return {document:{...fields,blocks:blocks??math},user,handwriting:h}
}

