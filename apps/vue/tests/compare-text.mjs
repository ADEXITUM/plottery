// Standalone CPU experiment. Serve only pinned assets from the local test fixture.
// No document data leaves the machine unless the operator runs --remote.
import {createServer} from 'node:http'
import {readFile,writeFile,stat} from 'node:fs/promises'
import {createReadStream} from 'node:fs'
import {chromium} from 'playwright-core'
import {lectureAPI} from '../scripts/lecture.mjs'
import {instruction} from '../src/editor/transform-prompt.mjs'

const root=new URL('../../../local/speech-demo/',import.meta.url)
const examples=JSON.parse(await readFile(new URL('cases.json',root),'utf8'))
const remote=process.argv.includes('--remote')
const local=process.argv.includes('--local')
if(!local&&!remote)throw Error('Select --local or --remote')
const assets=['transformers.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm',
  ...['config.json','tokenizer_config.json','tokenizer.json','generation_config.json','onnx/model_quantized.onnx'].map(n=>'onnx-community/Qwen3-0.6B-ONNX/'+n)]
const api=lectureAPI('')
const service=createServer((req,res)=>api(req,res,async()=>{
  if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return}
  const name=req.url.slice(1)
  res.setHeader('Cross-Origin-Opener-Policy','same-origin')
  res.setHeader('Cross-Origin-Embedder-Policy','require-corp')
  if(!name){
    res.setHeader('Content-Type','text/html')
    return res.end('<!DOCTYPE html><html data-lab></html>')
  }
  const file=assets.includes(name)?new URL(name,root):['models.js','text-worker.js'].includes(name)?new URL('../public/speech/'+name,import.meta.url):null
  if(!file){res.writeHead(404);res.end();return}
  try{
    const info=await stat(file)
    if(req.headers.range){
      const [,a,b]=/^bytes=(\d+)-(\d+)$/.exec(req.headers.range)
      res.writeHead(206,{'Content-Length':Number(b)-Number(a)+1,'Content-Range':'bytes '+a+'-'+b+'/'+info.size})
      return createReadStream(file,{start:Number(a),end:Number(b)}).pipe(res)
    }
    res.writeHead(200,{'Content-Length':info.size,'Content-Type':name.endsWith('.js')?'text/javascript':'application/octet-stream'})
    createReadStream(file).pipe(res)
  }catch{res.writeHead(404);res.end()}
}))
await new Promise(done=>service.listen(0,'127.0.0.1',done))
const origin='http://127.0.0.1:'+service.address().port
const task='outline'
let browser
try{
  if(local){
    browser=await chromium.launch({channel:'chrome'})
    const page=await browser.newPage()
    page.on('pageerror',e=>console.log(e.message))
    page.on('console',m=>{if(/^[{[]/.test(m.text()))console.log(m.text().slice(0,220))})
    await page.goto(origin)
    await page.evaluate(async()=>{
      const {install,inventory}=await import('/models.js')
      await install('qwen',new AbortController().signal,()=>{})
      console.log(JSON.stringify(await inventory()))
    })
    await page.evaluate(async()=>{
      window.cpu=new Worker('/text-worker.js',{type:'module'})
      await new Promise((resolve,reject)=>{
        window.cpu.onerror=()=>reject(Error('Worker module failed'))
        window.cpu.onmessage=({data})=>{if(data.phase==='ready')resolve()}
        window.cpu.postMessage({ping:true})
      })
    })
    await page.context().setOffline(true)
    const outputs=await page.evaluate(async({items,system})=>{
      const worker=window.cpu
      const results=[]
      for(const text of items){
        const start=performance.now()
        const result=await new Promise((resolve,reject)=>{
          let first,threads
          const timer=setTimeout(()=>reject(Error('Timeout')),210000)
          worker.onerror=()=>reject(Error('Worker failed'))
          worker.onmessage=({data})=>{
            if(data.phase==='partial'&&data.delta.trim()&&!first)first=Math.round(performance.now()-start)
            if(data.threads)threads=data.threads
            if(data.phase==='error')reject(Error(data.error))
            if(data.phase==='done'){
              clearTimeout(timer)
              resolve({...data,first,threads,ms:Math.round(performance.now()-start)})
            }
          }
          worker.postMessage({text,system})
        })
        results.push(result)
        console.log(JSON.stringify(result))
      }
      worker.terminate()
      return results
    },{items:examples.map(e=>e.text),system:instruction(task)})
    await writeFile(new URL('qwen.json',root),JSON.stringify(outputs,null,2))
  }
  if(remote){
    const outputs=[]
    for(const item of examples){
      const start=Date.now()
      const response=await fetch(origin+'/api/lecture',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin},body:JSON.stringify({text:item.text,task})})
      if(!response.ok)throw Error('Server status '+response.status)
      const result={...await response.json(),ms:Date.now()-start}
      console.log(result.ms,result.cost)
      outputs.push(result)
    }
    await writeFile(new URL('deepseek.json',root),JSON.stringify(outputs,null,2))
  }
}finally{await browser?.close();service.close()}
