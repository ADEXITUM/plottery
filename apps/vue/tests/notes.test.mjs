import test from 'node:test'
import assert from 'node:assert/strict'
import {planNotes,parseNotes,fitNotes,planSections,joinSections} from '../src/editor/notes.ts'
import {editText} from '../src/data/paragraphs.ts'

const options={definitions:true,keepLists:true,terms:'миозин',style:'structured'}
test('Required terms, lists and definitions survive an impossible page target',async()=>{
  const plan=planNotes('Тема 1\nКость — орган. Много слов. Не сокращать миозин.\n1. Скелет\n2. Суставы',options)
  const draft=await fitNotes(plan,1,s=>s.split('\n').length,new AbortController().signal,()=>{})
  assert.equal(draft,'# Тема 1\nКость — орган.\nНе сокращать миозин.\n1. Скелет\n2. Суставы')
  assert.equal(parseNotes(draft).paragraphStyles[0].heading,true)
})
test('Page fit works on complete sentences with cancellation',async()=>{
  const plan=planNotes(Array.from({length:150},(_,n)=>'Предложение '+n+'.').join('\n'),options)
  const task=new AbortController()
  const text=await fitNotes(plan,4,s=>Math.ceil(s.split('\n').length/9),task.signal,()=>{})
  assert.equal(text.split('\n').length,36)
  task.abort()
  await assert.rejects(fitNotes(plan,1,()=>1,task.signal,()=>{}),{name:'AbortError'})
})
test('Each selected file keeps its own first paragraph even below the minimum page count',async()=>{
  const plan=planSections(['Глава 1\nОдин пример.','Глава 2\nДругой пример.'],options)
  const parts=await fitNotes(plan,1,parts=>parts.length,new AbortController().signal,()=>{})
  const doc=joinSections(parts,false)
  assert.equal(doc.text,'Глава 1\nОдин пример.\nГлава 2\nДругой пример.')
  assert.deepEqual(doc.paragraphStyles.map(p=>!!p.pageBreakBefore),[true,false,true,false])
  assert.ok(doc.paragraphStyles[2].heading)
  assert.equal(joinSections(['Текст без разделения'],true).paragraphStyles,undefined)
})
test('Paragraph appearance stays with the untouched suffix',()=>{
  const doc={text:'Первый\nЗаголовок',blocks:[],paragraphStyles:[{}, {heading:true}]}
  editText(doc,'Первый\nДругой\nЗаголовок')
  assert.equal(doc.paragraphStyles[2].heading,true)
  assert.ok(!doc.paragraphStyles[1].heading)
})

test('A short draft keeps headings with their content',()=>{
  const plan=planNotes('Тема 1\nПервый пример.\nТема 2\nВторой пример.',options)
  assert.match(plan.compose(1),/^# Тема \d\n\S+ пример\.$/)
  assert.equal(plan.compose(plan.count).split('\n').length,4)
})

test('A generous page ceiling retains the entire short source without stretching paragraphs',async()=>{
  const source='Два предложения. Они рядом.\nЗавершение.'
  const draft=await fitNotes(planNotes(source,options),25,()=>5,new AbortController().signal,()=>{})
  assert.equal(draft,source)
})
