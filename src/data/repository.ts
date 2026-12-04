import { blankState, migrateBed, type Records } from './model'
import '../handwriting/engine'

type Kind = keyof Records
export const ids = {user:'local-user',handwriting:'personal-hand',document:'current-letter'} as const
export interface Repository {
  load<K extends Kind>(kind:K,id:string):Promise<Records[K]>
  save<K extends Kind>(kind:K,id:string,value:Records[K]):Promise<void>
}
function key(kind:Kind,id:string) { return 'plottery.v1.'+kind+'.'+id }
function writeRecord(kind:Kind,id:string,value:Records[Kind]) {
  localStorage.setItem(key(kind,id),JSON.stringify({version:1,id,updatedAt:new Date().toISOString(),value}))
}
export function installLocalDocument(records:Records) {
  const undo=new Map<string,string|null>()
  try {
    for(const kind of Object.keys(ids) as Kind[]) {
      const k=key(kind,ids[kind]),before=localStorage.getItem(k)
      writeRecord(kind,ids[kind],records[kind]);undo.set(k,before)
    }
  } catch(e) {
    for(const [k,raw] of undo) {if(raw===null)localStorage.removeItem(k);else localStorage.setItem(k,raw)}
    throw e
  }
}
function migrated<K extends Kind>(kind:K):Records[K] {
  const state=blankState()
  if(kind==='handwriting') {
    state.handwriting.hand=window.PocherkProfile.read(state.handwriting.hand)
    const old=JSON.parse(localStorage.getItem('roscherk.notebook.v1') || 'null')
    if(old && typeof old.text==='string' && old.letters && typeof old.letters==='object') state.handwriting.notebook=old
    for(const lang of ['ru','en'] as const) state.handwriting.passages[lang]=Number(localStorage.getItem('roscherk.passages.v1.'+lang))||0
  }
  if(kind==='user') {
    const theme=JSON.parse(localStorage.getItem('pocherk.design-look.v1') || 'null')?.theme
    if(theme==='tide' || theme==='apricot') state.user.theme=theme
  }
  return state[kind]
}
export const localRepository:Repository = {
  async load(kind,id) {
    const raw=localStorage.getItem(key(kind,id))
    if(!raw) return migrated(kind)
    const record=JSON.parse(raw)
    if(record.version!==1 || record.id!==id || !record.value || typeof record.value!=='object') throw new Error('Неверная версия записи')
    if(kind==='document') {
      const {math,blocks,...document}=record.value
      return {...document,blocks:blocks??math??[]}
    }
    if(kind==='user'&&record.value.bed)record.value.bed=migrateBed(record.value.bed)
    return record.value
  },
  async save(kind,id,value) {
    writeRecord(kind,id,value)
  },
}
