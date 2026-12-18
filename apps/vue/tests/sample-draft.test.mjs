import test from 'node:test'
import assert from 'node:assert/strict'
import {axes} from '../src/handwriting/fit.ts'

globalThis.window={}
globalThis.matchMedia=()=>({matches:false})
const {defaultHandwriting,loadDraft,resetDraft,sampleHandwriting,saveDraft}=await import('../src/sample/draft.ts')
const {engine}=await import('../src/handwriting/engine.ts')
const key='plottery.sample.v1'
const studio=[['plottery.v1.document.current-letter','letter'],['plottery.v1.user.local-user','bed'],
  ['plottery.v1.handwriting.personal-hand','hand'],['plottery.print-speed','standard']]
function storage(){
  const values=new Map(studio)
  window.localStorage={
    getItem:k=>values.get(k)??null,
    setItem:(k,v)=>values.set(k,v),
    removeItem:k=>values.delete(k),
  }
  return values
}

test('round trip of every supported glyph, alternative forms, hidden personal strokes and tuning limits',()=>{
  const values=storage(),style=defaultHandwriting()
  assert.deepEqual(loadDraft(),{handwriting:style,restored:false,warning:''})
  assert.deepEqual([...values],studio)
  for(const [c,variants] of Object.entries(engine.library)){
    style.hand.forms[c]=variants.map((_,i)=>i)
    style.notebook.letters[c]=[[[0,-44],[12.5,0],[78,16]],[[2,-8]]]
  }
  style.notebook.connected=['а','m']
  style.libraryOnly=['Q','т']
  style.hand.locked=axes.map(axis=>axis.key)
  style.hand.seed=0xffffffff
  for(const family of Object.keys(engine.families))for(const edge of ['min','max']){
    style.hand.family=family
    style.hand.connection=edge==='min'?'arch':'wave'
    for(const axis of axes)style.hand[axis.key]=axis[edge]
    assert.equal(saveDraft(style),'')
    assert.deepEqual(loadDraft(),{handwriting:style,restored:true,warning:''})
  }
  const copy=sampleHandwriting(style)
  copy.hand.forms.Q.pop()
  copy.notebook.letters.а[0][0][0]=10
  assert.deepEqual(style,loadDraft().handwriting)
  assert.equal(resetDraft(),'')
  assert.deepEqual([...values],studio)
  assert.equal(loadDraft().restored,false)
})

test('storage accepts only style fields and ignores restored content, photo captions, paths and jobs',()=>{
  const values=storage(),style=defaultHandwriting()
  const extra={document:{text:'Other'},job:'G1',photo:'data:image/png',savedId:'id'}
  style.hand.forms={щ:[0,1],L:[0]}
  const input={...style,...extra,notebook:{...style.notebook,text:'photo caption'},
    hand:{...style.hand,personalForms:{L:'svg'},handwritten:{щ:'svg'},review:{status:'confirmed'},...extra}}
  assert.equal(saveDraft(input),'')
  const saved=JSON.parse(values.get(key))
  assert.deepEqual(saved,{hand:style.hand,letters:{},connected:[],libraryOnly:[]})
  values.set(key,JSON.stringify({...saved,...extra,hand:input.hand,notebook:input.notebook}))
  assert.deepEqual(loadDraft().handwriting,style)
})

test('invalid forms, axes and points cannot replace the last good draft',()=>{
  const values=storage(),style=defaultHandwriting()
  assert.equal(saveDraft(style),'')
  const old=values.get(key)
  for(const patch of [{family:'__proto__'},{seed:-1},{seed:2**32},{connection:'odd'},{locked:['text']},
    {size:121},{slant:NaN},{width:44},{rhythm:'55'},{forms:{a:[]}},{forms:{a:[-1]}},
    {forms:{a:[engine.library.a.length]}},{forms:{constructor:[0]}}]){
    assert.ok(saveDraft({...style,hand:{...style.hand,...patch}}))
  }
  const line=Array(768).fill([1,1])
  for(const letters of [{ab:[[[0,0]]]},{a:[]},{a:[[]]},{a:[[[79,0]]]},{a:[[[0,-45]]]},{a:[[[0,Infinity]]]},
    {a:Array(65).fill([[1,1]])},{a:[[...line,[1,1]]]},{a:Array(6).fill(line)},
    Object.fromEntries(Object.keys(engine.library).slice(0,40).map(c=>[c,Array(4).fill(line)]))]){
    assert.ok(saveDraft({...style,notebook:{letters}}))
  }
  assert.ok(saveDraft({...style,libraryOnly:['а']}))
  assert.equal(values.get(key),old)
})

test('a damaged or oversized draft is not rewritten on open',()=>{
  const values=storage()
  for(const raw of ['{','{}',' '.repeat(2_000_001),JSON.stringify({hand:defaultHandwriting().hand,letters:{a:[[[]]]}})]){
    values.set(key,raw)
    const result=loadDraft()
    assert.equal(result.restored,false)
    assert.ok(result.warning)
    assert.deepEqual(result.handwriting,defaultHandwriting())
    assert.equal(values.get(key),raw)
  }
})

test('read-only storage keeps the previous style and reports failed saving and reset',()=>{
  const values=storage(),style=defaultHandwriting()
  style.hand.joins=70
  assert.equal(saveDraft(style),'')
  const saved=[...values]
  const denied=()=>{throw Error('denied')}
  window.localStorage.setItem=window.localStorage.removeItem=denied
  const {handwriting,restored,warning}=loadDraft()
  assert.equal(restored,true)
  assert.ok(warning)
  assert.deepEqual(handwriting,style)
  handwriting.hand.joins=80
  assert.ok(saveDraft(handwriting))
  assert.ok(resetDraft())
  assert.deepEqual([...values],saved)
  Object.defineProperty(window,'localStorage',{get:denied,configurable:true})
  try{
    assert.ok(loadDraft().warning)
    assert.ok(saveDraft(handwriting))
    assert.ok(resetDraft())
    assert.equal(handwriting.hand.joins,80)
  }finally{delete window.localStorage}
})
