import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {ask} from '../src/editor/lecture-ai.ts'
import {lectureAPI} from '../server/lecture.mjs'
import {lecturePrompt} from '../src/editor/lecture-format.ts'

async function app(t,options){
  const server=createServer(lectureAPI(lecturePrompt(),options))
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const origin='http://127.0.0.1:'+server.address().port
  const send=(path,init={})=>fetch(new URL(path,origin),{...init,headers:{origin,...init.headers}})
  const post=(input,headers={})=>send('./api/lecture',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(input)})
  return {post,send,ask:(text,task='summary')=>ask(text,task,undefined,send)}
}
test('server owns the credential, prompt, route and budget',async t=>{
  const calls=[]
  const api=await app(t,{key:'mock-key',send:async(url,options)=>{
    calls.push({url,options})
    return Response.json({choices:[{finish_reason:'stop',message:{content:' # Тема '}}],usage:{cost:.000392}})
  }})
  assert.deepEqual(await (await api.send('./api/lecture')).json(),{available:true})
  assert.deepEqual(await api.ask('Лекция'),{text:'# Тема',cost:.000392})
  await api.ask('Сердце','generate')
  assert.equal(calls.length,2)
  const {url,options}=calls[0]
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(options.headers.Authorization,'Bearer mock-key')
  assert.equal(options.redirect,'error')
  const {provider,messages,max_tokens,model}=JSON.parse(options.body)
  assert.equal(model,'deepseek/deepseek-v4-flash')
  assert.equal(max_tokens,2400)
  assert.deepEqual(provider.max_price,{prompt:.15,completion:.3,request:0})
  assert.equal(provider.data_collection,'deny')
  assert.equal(provider.allow_fallbacks,false)
  assert.equal(messages.length,2)
  assert.ok(messages[0].content.includes(lecturePrompt()))
  assert.match(messages[0].content,/только для явного отношения/)
  assert.deepEqual(messages[1],{role:'user',content:'Лекция'})
  assert.notEqual(messages[0].content,JSON.parse(calls[1].options.body).messages[0].content)
  for(const task of ['tree','flow','brief','outline','compare']){
    await api.ask('Выделение',task)
    const [system,user]=JSON.parse(calls.at(-1).options.body).messages
    assert.ok(!system.content.includes(lecturePrompt()))
    assert.deepEqual(user,{role:'user',content:'Выделение'})
  }
})
test('no credential, wrong origin, oversized payload and untrusted model overrides stay local',async t=>{
  const input={task:'summary',text:'данные'}
  let count=0
  const send=()=>{count++;throw Error('unexpected')}
  const disabled=await app(t,{key:'',send})
  assert.equal((await disabled.post(input)).status,503)
  const api=await app(t,{key:'test',send})
  assert.equal((await api.post(input,{origin:'https://invalid.example'})).status,403)
  assert.equal((await api.post({...input,model:'test'})).status,400)
  assert.equal((await api.post({...input,text:'я'.repeat(48001)})).status,413)
  await assert.rejects(api.ask('я'.repeat(48001)),/размер/)
  assert.equal(count,0)
})
test('vision accepts a bounded PNG crop only and pins the model and rates',async t=>{
  const calls=[]
  const api=await app(t,{key:'test',send:async(_,options)=>{
    calls.push(JSON.parse(options.body))
    return Response.json({choices:[{finish_reason:'stop',message:{content:'{}'}}]})
  }})
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const input={task:'diagram-image',image:png}
  for(const bad of [{...input,text:'data'},{...input,model:'test'},{...input,image:'https://example.org/'},{...input,image:png+'a'.repeat(600000)}]){
    assert.equal((await api.post(bad)).status,400)
  }
  assert.equal((await api.post(input)).status,200)
  assert.equal(calls.length,1)
  assert.equal(calls[0].model,'google/gemini-2.5-flash-lite')
  assert.equal(calls[0].messages[0].content[1].image_url.url,png)
  assert.equal(calls[0].max_tokens,900)
  assert.equal(calls[0].provider.max_price.image,.00015)
  assert.equal(calls[0].provider.allow_fallbacks,false)
})
test('no retry or raw provider errors, truncated output rejected and quota enforced',async t=>{
  let n=0,time=0
  const api=await app(t,{key:'test',now:()=>time,send:async()=>++n===1?
    Response.json({choices:[{finish_reason:'length',message:{content:'...'}}]}):new Response('secret',{status:401})})
  await assert.rejects(api.ask('text'),/обрезан/)
  for(let i=1;i<10;i++)await assert.rejects(api.ask('text'),/Сервер не ответил/)
  await assert.rejects(api.ask('text'),/лимит/)
  assert.equal(n,10)
  time=3600000
  await assert.rejects(api.ask('text'),/Сервер не ответил/)
  assert.equal(n,11)
})
