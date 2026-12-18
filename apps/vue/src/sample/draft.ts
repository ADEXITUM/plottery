import {blankState,type Records} from '../data/model.ts'
import {engine} from '../handwriting/engine.ts'
import {axes} from '../handwriting/fit.ts'

type Handwriting=Records['handwriting']
const key='plottery.sample.v1'
const maxLength=2_000_000
const unavailable='Локальное хранилище недоступно. Изменения останутся только в этой вкладке.'
const invalid='Не удалось прочитать параметры почерка. Выберите семейство и настройте почерк заново.'

export function defaultHandwriting():Handwriting{
  const {handwriting}=blankState()
  return {...handwriting,notebook:{text:'',letters:{},connected:[]},libraryOnly:[]}
}

function record(value:unknown):value is Record<string,unknown>{
  return !!value&&typeof value==='object'&&!Array.isArray(value)
}
function choices(values:unknown,allowed:(key:string)=>boolean):string[]{
  if(!Array.isArray(values)||values.some(v=>typeof v!=='string'||!allowed(v)))throw Error(invalid)
  return [...new Set(values)]
}

// Rebuild only workshop fields. In particular the pen runtime also understands
// raw SVG paths in personalForms and handwritten. Never copy those from storage.
export function sampleHandwriting(raw:unknown):Handwriting{
  if(!record(raw)||!record(raw.hand)||!record(raw.hand.forms)||
     !record(raw.notebook)||!record(raw.notebook.letters))throw Error(invalid)
  const result=defaultHandwriting(),{hand,notebook}=result
  const {family,seed,connection}=raw.hand
  if(typeof family!=='string'||!Object.hasOwn(engine.families,family)||
     typeof seed!=='number'||!Number.isInteger(seed)||seed<0||seed>0xffffffff)throw Error(invalid)
  hand.family=family
  hand.seed=seed
  if(connection!==undefined){
    if(connection!=='balanced'&&connection!=='flat'&&connection!=='wave'&&connection!=='arch')throw Error(invalid)
    hand.connection=connection
  }
  hand.locked=choices(raw.hand.locked,name=>axes.some(axis=>axis.key===name))
  for(const {key,min,max} of axes){
    const value=raw.hand[key]
    if(value===undefined&&hand[key]===undefined)continue
    if(typeof value!=='number'||!Number.isInteger(value)||value<min||value>max)throw Error(invalid)
    hand[key]=value
  }
  for(const [c,forms] of Object.entries(raw.hand.forms)){
    if(!Object.hasOwn(engine.library,c)||!Array.isArray(forms)||!forms.length||
       forms.some(i=>!Number.isInteger(i)||i<0||i>=engine.library[c].length))throw Error(invalid)
    hand.forms[c]=[...new Set(forms)]
  }
  let points=0
  for(const [c,lines] of Object.entries(raw.notebook.letters)){
    if(!Object.hasOwn(engine.library,c)||!window.PocherkStrokes.valid(lines))throw Error(invalid)
    const count=lines.reduce((n,line)=>n+line.length,0)
    points+=count
    if(count>4096||points>120_000)throw Error('Слишком много точек. Упростите штрихи буквы «'+c+'».')
    notebook.letters[c]=lines.map(line=>line.map(([x,y])=>[x,y]))
  }
  const drawn=(c:string)=>Object.hasOwn(notebook.letters,c)
  notebook.connected=choices(raw.notebook.connected??[],drawn)
  result.libraryOnly=choices(raw.libraryOnly??[],drawn)
  return result
}

export function loadDraft(){
  let saved:string|null
  try{saved=window.localStorage.getItem(key)}
  catch{return {handwriting:defaultHandwriting(),restored:false,warning:unavailable}}
  let warning=''
  try{
    // Reading may succeed even if the browser denies all writes.
    const probe=key+'.probe'
    window.localStorage.setItem(probe,'1')
    window.localStorage.removeItem(probe)
  }catch{warning=unavailable}
  if(saved===null)return {handwriting:defaultHandwriting(),restored:false,warning}
  try{
    if(saved.length>maxLength)throw Error(invalid)
    const {hand,letters,connected,libraryOnly}=JSON.parse(saved)
    const handwriting=sampleHandwriting({hand,notebook:{letters,connected},libraryOnly})
    return {handwriting,restored:true,warning}
  }catch{
    return {handwriting:defaultHandwriting(),restored:false,
      warning:warning||'Черновик пробы повреждён. Открыт исходный почерк. Первая правка заменит черновик.'}
  }
}

export function saveDraft(value:Handwriting):string{
  let saved:string
  try{
    const {hand,notebook:{letters,connected},libraryOnly}=sampleHandwriting(value)
    saved=JSON.stringify({hand,letters,connected,libraryOnly})
  }catch(e){return e instanceof Error?e.message:invalid}
  if(saved.length>maxLength)return 'Черновик слишком большой для сохранения. Упростите личные штрихи.'
  try{window.localStorage.setItem(key,saved);return ''}
  catch{return unavailable}
}

export function resetDraft():string{
  try{window.localStorage.removeItem(key);return ''}
  catch{return 'Не удалось удалить черновик. Проверьте доступ к локальному хранилищу.'}
}
