import test from 'node:test'
import assert from 'node:assert/strict'
import {createEditHistory} from '../src/editor/history.ts'

test('rapid typing is one undo step, separate from an inserted object',()=>{
  const history=createEditHistory()
  history.reset({text:'',drawing:false})
  history.push({text:'А',drawing:false},'insertText',100)
  history.push({text:'Аб',drawing:false},'insertText',250)
  history.push({text:'Аб',drawing:true},'',300)
  assert.deepEqual(history.undo(),{text:'Аб',drawing:false})
  assert.deepEqual(history.undo(),{text:'',drawing:false})
  assert.deepEqual(history.redo(),{text:'Аб',drawing:false})
  assert.deepEqual(history.redo(),{text:'Аб',drawing:true})
})

test('a branch clears redo and opening a document clears the previous history',()=>{
  const history=createEditHistory(2)
  history.reset('old')
  history.push('first')
  history.push('second')
  history.push('third')
  assert.equal(history.undo(),'second')
  assert.equal(history.undo(),'first')
  assert.equal(history.undo(),undefined)
  history.push('branch')
  assert.equal(history.canRedo.value,false)
  history.reset('another document')
  assert.equal(history.canUndo.value,false)
})
