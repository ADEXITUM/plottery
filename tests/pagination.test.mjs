import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.window=globalThis
for(const source of ['priority','other','latin','symbols','ru-forms','latin-digit-forms','accents','variation','pen','strokes']) {
  await import('../src/handwriting/runtime/'+source+'.js')
}
const profile={...PocherkPen.families.round,family:'round',seed:17,forms:{}}
const options={width:320,lineHeight:40,wrap:true}
const layout=(s,rows)=>PocherkPen.paginate(s,profile,options,rows)
test('explicit empty lines occupy space across page breaks',()=>{
  const pages=layout('а\r\n\r\nб\n',2)
  assert.equal(pages.count,2)
  assert.deepEqual([pages.text(0),pages.text(1)],['а\n\n','б\n'])
  assert.equal(layout('',3).count,1)
  assert.equal(layout('а\nб\n',2).count,2)
})
test('wrapping preserves every symbol, accent and unsupported character',()=>{
  const text='вот ещё слово '.repeat(7)+'ш'.repeat(70)+'\n\nca\u0066e\u0301 🙂'
  const pages=layout(text,3)
  assert.ok(pages.count>1)
  assert.equal(Array.from({length:pages.count},(_,i)=>pages.text(i)).join(''),text.normalize('NFC'))
  assert.deepEqual(pages.absent,['🙂'])
})
test('saved pen movements retain pen lifts and combine with library letters',()=>{
  const strokes=[[[12,-24],[18,-8],[20,0]],[[23,-8]]]
  const forms=PocherkStrokes.compile({'М':strokes,'★':strokes,'а':[[[2,99]]]})
  assert.deepEqual(Object.keys(forms),['М','★'])
  assert.deepEqual(forms.М,{w:13,strokes:['M1.00 -24.00Q7.00 -8.00 8.00 -4.00L9.00 0.00','M12.00 -8.00l0 .12']})
  const text='Мама★'
  assert.deepEqual(PocherkPen.lines(text,{...profile,personalForms:forms},options).absent,[])
  assert.deepEqual(PocherkPen.lines(text,{...profile,handwritten:forms},options).absent,['а','м'])
  assert.deepEqual(PocherkPen.lines(text,profile,options).absent,['★'])
})
