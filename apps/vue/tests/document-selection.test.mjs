import test from 'node:test'
import assert from 'node:assert/strict'
import {listBreaks,selectWords,words} from '../src/editor/document/selection.ts'

test('selection uses proportional advances, includes whole words and leaves neighbouring lines out',()=>{
  const ctx={measureText:t=>({width:t.length})}
  const rows=['первый','второй','третий'].map((word,i)=>words(ctx,'до '+word+' после',{x:0,y:12*i,w:150,h:10}))
  const block={x:0,y:0,w:150,h:34,rows}
  assert.equal(selectWords([block],{x:28,y:1,w:65,h:23}).text,'первый\nвторой')
  assert.equal(selectWords([block],{x:31,y:1,w:7,h:8}).text,'первый')
  assert.equal(selectWords([block],{x:0,y:11,w:20,h:10}).text,'до')
})
test('inline list labels respect decimals, dates and the numbering sequence',()=>{
  assert.equal(listBreaks('1. Изучить 12.5 2. Критика источников 3. Наука'),'1. Изучить 12.5\n2. Критика источников\n3. Наука')
  assert.equal(listBreaks('2. Закрепление 3. Формирование 4. Знакомство'),'2. Закрепление\n3. Формирование\n4. Знакомство')
  assert.equal(listBreaks('Дата 2. 12. 2026. Число 3.14'),'Дата 2. 12. 2026. Число 3.14')
})
