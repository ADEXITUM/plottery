// Static allowlist. Neither audio nor model keys are included in network requests.
const cdn='https://cdn.jsdelivr.net/npm/'
const runtime=cdn+'@huggingface/transformers@3.8.1/dist/'
const revisions={small:'36050c46d777d46dc4b5f43f6d90574fc38f8732',base:'27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c'}
const shared=[
  ['mediabunny.mjs',765817,'d531d133181dd8e93b36dff812f6a308a543b2833f1cd3a820b9e4015fe2f1ab',cdn+'mediabunny@1.66.7/dist/bundles/mediabunny.min.mjs'],
  ['transformers.min.js',888173,'aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa'],
  ['ort-wasm-simd-threaded.jsep.mjs',44484,'08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'],
  ['ort-wasm-simd-threaded.jsep.wasm',21596019,'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39']
]
const encoder='onnx/encoder_model_quantized.onnx',decoder='onnx/decoder_model_merged_quantized.onnx'
const weights={
  small:[
    ['config.json',2227,'457854d452f17661e197d74aee12b8e74fb75ba30ebfaa7426d0d61ea1e08a18'],
    ['generation_config.json',3893,'f538b28220c6a6d6f1af1458d4141cacb4ef4963df3de98a19490440c412ddf0'],
    ['tokenizer_config.json',282683,'2a4c4281cf9f51ac6ccc406fdc711a087afe6530f671fa7b80953edc498275ce'],
    [encoder,92326160,'a43a83f3c5361cd591cfa7c36f14b43cf7cb22f47a415cc14a8d557be800fa92'],
    [decoder,156750845,'ec07c3cbb64172c39791e26ee870a65ac22b458c36722bfe2776b3dbf741e0c9']
  ],
  base:[
    ['config.json',2243,'f4d0608f7d918166da7edb3e188de5ef1bfe70d9802e785d271fd88111e9cf4b'],
    ['generation_config.json',3832,'61070cf8de25b1e9256e8e102ded49d8d24a8369ed36ef84fdf21549e68125a0'],
    ['tokenizer_config.json',282682,'2e036e4dbacfdeb7242c7d4ec4149f4a16e86026048f94d1637e3a8ee9c6a573'],
    [encoder,23201314,'5862993336bf33acd23736071aae2b32261d3b1b2f37780194460d4ef974dd46'],
    [decoder,53693315,'fa3ef9902734ce5ae6f9ef2bdb2ba9a6c4b5785b09f4f420ce036573dc9d090b']
  ]
}
const cacheName='plottery-speech-v1'
const key=hash=>new URL('./cache/'+hash,import.meta.url).href
function files(size){
  const repo='onnx-community/whisper-'+size+'/'
  const data=[...weights[size],['preprocessor_config.json',339,'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
    ['tokenizer.json',2480466,'27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566']]
  return [...shared,...data.map(([name,n,hash])=>[repo+name,n,hash,'https://huggingface.co/'+repo+'resolve/'+revisions[size]+'/'+name])]
    .map(([path,bytes,hash,remote])=>({path,bytes,hash,url:remote||runtime+path,key:key(hash)}))
}
async function missing(size){
  const cache=await caches.open(cacheName)
  const downloaded=new Set((await cache.keys()).map(r=>r.url))
  return files(size).filter(item=>!downloaded.has(item.key))
}
export async function needed(size){
  return (await missing(size)).reduce((n,item)=>n+item.bytes,0)
}
async function verify(buffer,item){
  const digest=await crypto.subtle.digest('SHA-256',buffer)
  const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
  if(hex!==item.hash)throw Error('Файл не прошёл проверку. Повторите загрузку.')
}
async function download(item,signal,progress){
  const url=document.documentElement.hasAttribute('data-lab')?new URL(item.path,import.meta.url):item.url
  const response=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
  if(!response.ok||!response.body)throw Error('Не удалось скачать '+item.path)
  const reader=response.body.getReader(),bytes=new Uint8Array(item.bytes)
  let count=0
  while(true){
    const {value,done}=await reader.read()
    if(done)break
    bytes.set(value,count);count+=value.length
    progress(count)
  }
  if(count!==item.bytes)throw Error('Неполная загрузка.')
  await verify(bytes,item)
  signal.throwIfAborted()
  await (await caches.open(cacheName)).put(item.key,new Response(bytes))
}
export async function install(size,signal,progress){
  const queue=await missing(size)
  const total=queue.reduce((sum,f)=>sum+f.bytes,0)
  let loaded=0
  for(const item of queue){
    for(let attempt=0;;attempt++){
      signal.throwIfAborted()
      try{await download(item,signal,n=>progress(loaded+n,total));break}
      catch(e){
        if(signal.aborted||attempt>=2||e.name==='QuotaExceededError')throw e
        await new Promise(resolve=>setTimeout(resolve,600*(attempt+1)))
      }
    }
    loaded+=item.bytes
  }
  signal.throwIfAborted()
}
export async function clearModels(){
  await caches.delete(cacheName)
}
export async function modelFiles(size){
  const cache=await caches.open(cacheName)
  const map=new Map(files(size).map(item=>[item.path,item.key]))
  return {
    async match(url){
      const path=new URL(url,import.meta.url).pathname.split('/models/').pop()
      const name=map.get(path)
      return name?cache.match(name):undefined
    },
    async put(){}
  }
}
export async function assetUrl(path){
  const item=files('small').find(x=>x.path===path)
  const res=await (await caches.open(cacheName)).match(item.key)
  if(!res)throw Error('Компонент распознавания отсутствует.')
  const bytes=await res.arrayBuffer()
  await verify(bytes,item)
  return URL.createObjectURL(new Blob([bytes],{type:path.endsWith('wasm')?'application/wasm':'text/javascript'}))
}
export async function loadModule(path){
  const url=await assetUrl(path)
  try{return await import(url)}finally{URL.revokeObjectURL(url)}
}
export async function hasFiles(){
  return (await (await caches.open(cacheName)).keys()).length>0
}
