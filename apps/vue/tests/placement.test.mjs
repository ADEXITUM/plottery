import test from 'node:test'
import assert from 'node:assert/strict'
import {editText} from '../src/data/paragraphs.ts'

test('inserts follow their paragraph when text is prepended, split or removed',()=>{
  const doc={text:'Один\nДва\nТри',blocks:[0,1,2,3,null].map(after=>({after}))}
  const anchors=()=>doc.blocks.map(b=>b.after)
  editText(doc,'Вступление\n\nОдин\nДва\nТри')
  assert.deepEqual(anchors(),[0,2,3,4,null])
  editText(doc,'Вступление\n\nОдин\nД\nва\nТри')
  assert.deepEqual(anchors(),[0,2,4,5,null])
  editText(doc,'Вступление\n\nД\nва\nТри')
  assert.deepEqual(anchors(),[0,1,3,4,null])
})

test('paragraph alignment follows a split and keeps following paragraphs intact',()=>{
  const doc={text:'Заголовок\nОсновной текст\nПодпись',alignments:['center','left','right'],blocks:[]}
  editText(doc,'Заголовок\nОсновной\nтекст\nПодпись')
  assert.deepEqual(doc.alignments,['center','left','left','right'])
  editText(doc,'Основной\nтекст\nПодпись')
  assert.deepEqual(doc.alignments,['left','left','right'])
})

test('captions pin trailing flow figures to the last nonempty paragraph without moving floating figures',()=>{
  const doc={text:'Первая\n\nВторая',blocks:[{after:1},{after:2},{after:null},{after:null,mode:'behind'}]}
  editText(doc,doc.text+'\nПодпись',true)
  assert.deepEqual(doc.blocks.map(b=>b.after),[1,2,2,null])
  editText(doc,doc.text+'!')
  assert.deepEqual(doc.blocks.map(b=>b.after),[1,2,2,null])
})
