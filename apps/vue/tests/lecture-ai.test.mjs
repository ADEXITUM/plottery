import {test} from 'node:test'
import assert from 'node:assert/strict'
import {budget,receipt,summarize} from '../src/editor/lecture-ai.ts'

test('only explicit text and instructions leave the client in a capped request',async()=>{
  const input='Запись № 1',format='Список',key='mock-key'
  assert.ok(budget(input,format).size>input.length)
  let calls=0
  const result=await summarize(input,format,key,new AbortController().signal,async(url,options)=>{
    calls++
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions')
    assert.equal(options.headers.Authorization,'Bearer '+key)
    assert.equal(options.redirect,'error')
    assert.equal(options.credentials,'omit')
    assert.equal(options.referrerPolicy,'no-referrer')
    assert.ok(!options.body.includes(key))
    const {provider,messages,max_tokens,model}=JSON.parse(options.body)
    assert.equal(model,'deepseek/deepseek-v4-flash')
    assert.equal(max_tokens,2400)
    assert.deepEqual(provider.max_price,{prompt:.15,completion:.3,request:0})
    assert.equal(provider.data_collection,'deny')
    assert.equal(provider.allow_fallbacks,false)
    assert.equal(messages.length,2)
    assert.ok(messages[0].content.endsWith(format))
    assert.deepEqual(messages[1],{role:'user',content:input})
    return Response.json({choices:[{finish_reason:'stop',message:{content:' # Тема '}}],usage:{cost:.000392}})
  })
  assert.deepEqual(result,{text:'# Тема',bill:'$0.000392'})
  assert.equal(calls,1)
  assert.match(receipt(),/не сообщена/)
  assert.match(receipt({cost:0}),/^\$0\.000000$/)
})

test('no retry, raw provider error, incomplete response or oversized input',async()=>{
  let n=0
  const ask=(reply,text='лекция')=>summarize(text,'формат','secret',undefined,async()=>{n++;return reply})
  await assert.rejects(ask(null,'ю'.repeat(25000)),/размер/)
  assert.equal(n,0)
  await assert.rejects(ask(new Response('secret',{status:401})),e=>!e.message.includes('secret')&&e.message.includes('401'))
  await assert.rejects(ask(Response.json({choices:[{finish_reason:'length',message:{content:'...'}}],usage:{cost:.001}})),/обрезан.*0\.001/)
  await assert.rejects(ask(new Response('bad')),/неполный/)
  assert.equal(n,3)
})
