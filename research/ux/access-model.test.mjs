import {test} from 'node:test'
import assert from 'node:assert/strict'
import {decide} from './access-model.mjs'

const principal = {id:'reader',kind:'customer'}
const order = {owner:'reader',plan:'month',status:'paid',starts:10,ends:20,used:0}
const state = {principal,order,now:15}
const page = {operation:'page.render'}
const ai = {operation:'ai.generate'}
const permit = (s,r=page) => decide(s,r).allow

test('one public fixture, no printable user payload',()=>{
  assert.deepEqual(decide({},{operation:'sample'}),{allow:true,asset:'sample-v1'})
  for (const key of ['text','strokes','image','template','page']) {
    assert.equal(permit({},{operation:'sample',[key]:'extra'}),false)
  }
})
test('another registration and client-side selections never grant Pro',()=>{
  for (const id of ['first','second','third']) {
    for (const operation of ['hand.apply','image.trace','series.prepare','ai.generate','page.render','unknown']) {
      assert.equal(permit({principal:{id,kind:'customer'}},{operation,plan:'term',paid:true}),false)
    }
  }
})
test('deny unverified, unpaid, revoked or unrelated orders',()=>{
  for (const change of [{owner:'someone'},{status:'pending'},{status:'refunded'},{plan:'invalid'},{ends:undefined}]) {
    assert.equal(permit({...state,order:{...order,...change}}),false)
  }
  assert.equal(permit({...state,principal:{...principal,kind:'partner'}}),false)
  assert.equal(permit({...state,principal:undefined}),false)
})
test('new requests respect the paid interval and known operation set',()=>{
  for (const now of [9,20,21,undefined]) assert.equal(permit({...state,now}),false)
  assert.equal(permit({...state,now:10}),true)
  assert.equal(permit(state,{operation:'new.feature'}),false)
  for (const operation of ['hand.apply','image.trace','series.prepare','page.render']) {
    assert.equal(permit(state,{operation}),true)
  }
})
test('AI needs a separate reservation, exhausting AI leaves printing intact',()=>{
  for (const [plan,limit] of [['month',20],['term',100]]) {
    const at = used => ({...state,order:{...order,plan,used}})
    assert.deepEqual(decide(at(limit-1),ai),{allow:true,requiresReservation:true})
    for (const used of [-1,limit,limit+1,undefined]) assert.equal(permit(at(used),ai),false)
    assert.equal(permit(at(limit)),true)
  }
})
