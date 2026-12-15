import test from 'node:test'
import assert from 'node:assert/strict'
import {handwritingSample,fallbackText} from '../src/handwriting/samples.ts'
import {alphabets,axes,axisValue,exampleWord,inContext,questions,range} from '../src/handwriting/fit.ts'

test('context covers positions, then different neighbors and NFC',()=>{
  assert.equal(inContext('кино тихо угол они ёж йод одного','о'),'одного они йод тихо')
  assert.equal(inContext('ёлки е\u0308ж пое\u0308м её','ё'),'ёж её поём ёлки')
})

test('every profile offers rhythm and connector shape',()=>{
  const hand={locked:[],forms:{}}
  const plan=questions('текст',hand,()=>false)
  for(const key of ['rhythm','flourish']){
    const axis=plan.find(q=>q.axis?.key===key).axis
    assert.equal(axisValue(hand,axis),55)
    assert.deepEqual(range(hand,axis),[0,100])
  }
})

test('each letter has a case-sensitive fallback example',()=>{
  for(const group of alphabets.slice(0,2)){
    for(const c of group.letters+group.letters.toLowerCase())assert.ok(exampleWord(c).includes(c),c)
  }
})

test('interleaved comparisons respect personal choices, minority scripts and local refinement',()=>{
  const hand={forms:{а:[1]},locked:['size'],slant:8}
  const plan=questions('аааа бвгдеёжзий x 3',hand,c=>c!=='б'&&c!==' ')
  const letters=plan.filter(q=>q.kind==='form').map(q=>q.letter)
  assert.deepEqual(letters.slice(0,3),['в','x','3'])
  assert.ok(!letters.includes('а')&&!letters.includes('б'))
  assert.ok(plan.every(q=>q.axis?.key!=='size'))
  assert.deepEqual(range(hand,axes[0]),[-2,18])
  assert.deepEqual(range({...hand,slant:18},axes[0],true),[15,21])
})

test('NFC and case fold within scripts, without crossing punctuation or losing ё, й',()=>{
  const {groups,paragraph}=handwritingSample('е\u0308ж Ёж еж и\u0306од abcаб-в')
  assert.deepEqual(groups,[
    {label:'Кириллица',line:'йод ёж еж аб',covered:7,total:7},
    {label:'Латиница',line:'abc',covered:3,total:3},
  ])
  assert.match(paragraph,/ёж Ёж еж йод/)
})
test('repeated combinations count once per gain, all occurrences in the denominator',()=>{
  const {groups}=handwritingSample('аааа мама мама дом '+'д'.repeat(40))
  assert.equal(groups[0].line,'мама аааа дом')
  assert.equal(groups[0].covered,18)
  assert.equal(groups[0].total,95)
})
test('empty sample is labelled, stable and bounded',()=>{
  assert.deepEqual(handwritingSample(''),{...handwritingSample(fallbackText),fallback:true})
  assert.deepEqual(handwritingSample('я I').groups,[])
  const long=handwritingSample('word '.repeat(1000)+'эпидемиология')
  assert.match(long.sample,/эпидемиология/)
  assert.ok(long.sample.split('\n').every(line=>line.length<=24))
})
