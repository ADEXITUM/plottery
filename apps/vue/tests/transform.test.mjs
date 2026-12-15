import test from 'node:test'
import assert from 'node:assert/strict'
import {localTransform,transformResult,entries,addedNumbers} from '../src/editor/transform.ts'

test('New numbers exclude list counters and keep decimal quantities',()=>{
  assert.deepEqual(addedNumbers('Доза 4,5','1. Доза 4,5\n2. Доза 4,6\n- 12\n- 12'),['4,6','12'])
})

test('Nested lists preserve sibling order, labels, numbering depth and links',()=>{
  for(const source of [
    'Ткани:\n- Мышцы\n  - Гладкие\n  - Сердечные\n- Кровь',
    'Ткани:\n  1. Мышцы\n  1.1 Гладкие\n  1.2 Сердечные\n  2. Кровь',
    'Ткани:\n\tМышцы\n\t\tГладкие\n\t\tСердечные\n\tКровь'
  ]){
    const {nodes,edges}=transformResult(localTransform(source,'tree'),'tree').blocks[0]
    assert.deepEqual(nodes.map(n=>n.label),['Ткани:','Мышцы','Гладкие','Сердечные','Кровь'])
    assert.deepEqual(edges.map(e=>nodes.findIndex(n=>n.id===e.from)),[0,1,1,0])
    assert.equal(new Set(nodes.map(n=>n.x+','+n.y)).size,nodes.length)
  }
  assert.equal(entries('2025 год')[0].label,'2025 год')
  assert.equal(entries('12.5 мг')[0].label,'12.5 мг')
  assert.equal(entries('1. Пример\n  12.5 мг')[1].label,'12.5 мг')
  assert.throws(()=>transformResult('А\nБ','tree'),/Сдвиньте/)
  assert.throws(()=>transformResult('А\n  Б\n    В\n      Г','tree'),/отступы/)
  assert.throws(()=>transformResult('А\n'.repeat(10),'flow'),/9 узлов/)
})
test('Flow and text transforms expose editable results without inventing a summary',()=>{
  const flow=transformResult(localTransform('А → Б -> В → Г','flow'),'flow').blocks[0]
  assert.equal(flow.edges.length,3)
  assert.equal(flow.nodes[2].x,flow.nodes[3].x)
  assert.equal(localTransform('Первое. Второе.\nТретье.','brief'),'Первое.\nТретье.')
  assert.equal(localTransform('Любой. Текст.','outline'),'- Любой.\n- Текст.')
  assert.equal(localTransform('Вид;Вес\nА;15','compare'),'Вид | Вес\nА | 15')
  assert.deepEqual(transformResult('|Вид|Вес|\n|---|---|\n|А|15|','compare').blocks[0].cells,[['Вид','Вес'],['А','15']])
  assert.throws(()=>transformResult('Вид | Вес\nА','compare'),/столбцов/)
})
