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
  if(doc.sources!==undefined&&(!Array.isArray(doc.sources)||doc.sources.some(s=>
    !s||typeof s.file!=='string'||!Number.isSafeInteger(s.page)||s.page<1||
    s.fileId!==undefined&&(typeof s.fileId!=='string'||!/^[a-f0-9]{64}$/.test(s.fileId))||
    s.area!==undefined&&(!s.area||!['block','image','frame'].includes(s.area.kind)||
      ![s.area.x,s.area.y,s.area.w,s.area.h].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||
      !s.area.w||!s.area.h||s.area.x+s.area.w>1.000001||s.area.y+s.area.h>1.000001)||
    s.text!==undefined&&typeof s.text!=='string'||s.image!==undefined&&(typeof s.image!=='string'||!/^data:image\/png;base64,[a-zA-Z0-9+/]+=*$/.test(s.image)))))
    throw Error('Повреждены исходные фрагменты документа.')

  const {math,blocks,...fields}=doc
  if(user.bed)user.bed=migrateBed(user.bed)
  return {document:{...fields,blocks:blocks??math},user,handwriting:h}
}
