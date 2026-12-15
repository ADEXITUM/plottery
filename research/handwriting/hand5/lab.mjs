// Serve only public reference pages and pinned local experiment files on loopback.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {extname} from 'node:path'
const root=new URL('../../../',import.meta.url)
const files=new Map([['/','research/handwriting/hand5/compare.html'],['/speech/','apps/vue/public/speech/index.html']])
for(const file of ['fit.js','compare.js','validation.js'])files.set('/'+file,'research/handwriting/hand5/'+file)
for(const file of ['worker.js','speech.js','decode.js','speech.css','models.js'])files.set('/speech/'+file,'apps/vue/public/speech/'+file)
for(const file of ['mediabunny.mjs','transformers.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm','example.wav',
  ...['small','base'].flatMap(size=>['config.json','generation_config.json','tokenizer_config.json','preprocessor_config.json','tokenizer.json',
    'onnx/encoder_model_quantized.onnx','onnx/decoder_model_merged_quantized.onnx'].map(n=>'onnx-community/whisper-'+size+'/'+n))])
  files.set('/speech/'+file,'local/speech-demo/'+file)
for(let id=0;id<14;id++)files.set('/page/'+id,'local/hand5-demo/authors/'+id+'.jpg')
files.set('/photo.js','apps/vue/src/handwriting/photo.js')
for(let id=100;id<=118;id++)files.set('/page/'+id,'local/hand5-demo/authors/'+id+'.jpg')
const parts=['priority','other','latin','symbols','ru-forms','latin-digit-forms','styles','accents','variation','pen']
const pen=async()=>(await Promise.all(parts.map(n=>readFile(new URL('apps/vue/src/handwriting/runtime/'+n+'.js',root),'utf8')))).join('\n;\n')
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.jpg':'image/jpeg','.wav':'audio/wav','.wasm':'application/wasm','.json':'application/json'}
const address='127.0.0.1',port=4320
createServer(async(req,res)=>{
  const path=files.get(req.url)
  if(req.headers.host!==address+':'+port||req.method!=='GET'||(!path&&req.url!=='/pen.js'))return res.writeHead(404).end()
  try{
    let body=path?await readFile(new URL(path,root)):await pen()
    if(req.url==='/speech/')body=body.toString().replace('<html lang="ru">','<html lang="ru" data-lab>')
    res.writeHead(200,{'Content-Type':types[extname(path||'pen.js')]||'application/octet-stream',
      'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
      'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
      'Content-Security-Policy':"default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'"})
    res.end(body)
  }catch{res.writeHead(404).end()}
}).listen(port,address,()=>console.log('http://'+address+':'+port+'/'))
