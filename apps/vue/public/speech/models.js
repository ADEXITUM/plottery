// Static allowlist. Neither audio nor model keys are included in network requests.
const cdn='https://cdn.jsdelivr.net/npm/'
const runtime=cdn+'@huggingface/transformers@3.8.1/dist/'
const revisions={qwen:'79346d370dfae34801d26993fda9ae2372900fd0',small:'36050c46d777d46dc4b5f43f6d90574fc38f8732',base:'27a07b4b52b3a4c5886134bb4320e93e1a4bbc7c'}
const shared=[
  ['mediabunny.mjs',765817,'d531d133181dd8e93b36dff812f6a308a543b2833f1cd3a820b9e4015fe2f1ab',cdn+'mediabunny@1.66.7/dist/bundles/mediabunny.min.mjs'],
  ['transformers.min.js',888173,'aa5002b70e789798da263f5f99c62bd3e8fcd0c119258a493c40c180648365fa'],
  ['ort-wasm-simd-threaded.jsep.mjs',44484,'08fb86ec433c78bfb032c5d84a68b8e8e5a8d81268fa39e24314179a5767a5b9'],
  ['ort-wasm-simd-threaded.jsep.wasm',21596019,'c46655e8a94afc45338d4cb2b840475f88e5012d524509916e505079c00bfa39']
]
const encoder='onnx/encoder_model_quantized.onnx',decoder='onnx/decoder_model_merged_quantized.onnx'
// SHA-256 of each 32 MiB range of the pinned Q8 model. A partial
// installation is resumable without trusting unverified cache entries.
const piece=32*1024*1024
const hashes=[
  'ef6b089a1a06cb505d3585dfa201cdf056328b7a2226be3cef44f50935244456',
  '19eaaaf9d39633a6b42386686081691daef922d1047deac97aaae7f0fecf41fc',
  'aaf0d780a10591ac0133c093e84f871eb24d60719221edbd9c7808ec247d41a6',
  '04a33c30809a18f74d0b2ccc7ff127742f709ab49b7e46300d52f39108a5ec74',
  '00889bb0f2d6e497acc7b8c6d1e488ea2cc615c86720791b8df84a129d11bafe',
  'ce71a581ce5d5e1fafec8f7b92dce1f66a28b3144ddaa6ba2d2ec6fbb5e6943c',
  '9a1decdd9bb2bca004c2ce8a2b5f518e77e12cad9fa184d5f432316e85e0508b',
  '3964fa51671a8941889dd73daa87a5a146e1df2a30684787583eba6918afbaa1',
  'b5d9a1ef1117a0a19aab85df46b5357866b37f65f62e7947d00b3216d90b2de9',
  'c271f6e323c2e2c7cc1cf52429a65a4a88a0b33540a5a1054847c0afcac54323',
  '43c3b11ab10a4634b7a8d6ce152828aa33b4e3de49c2532f6498b5cd0ce1bd21',
  '821e91a478f6472c6de9fce27d559ede3a5cd984bf3ebe929e0d9a57ebd5d7ee',
  '1d2837bb7c42f995ca3b0bad706915d8808d9091827e683413b049dc0c0bc772',
  'bf3dac2e40ecf13970f433e043f79580b770eb7154248bbbfcd555884da566bd',
  '1bdcfc31703552a080cdf63e9229425e776cd21c1b0b566f7f0708265237035d',
  'd0eadeead7d189d876e52a89f431a609ab68856712b9d469fd3a4467c367a8d6',
  'c959371f72f3ea25fc8098214d0a376c3ba04d54bae24fd76db58d093190fcfb',
  '4446a2ba316bfcd4a32e5a0dd778444a9f28c630c19f7d8b64f58887e35578fc',
  '616b51d10b8dcc12f6b893d476a98bafc57d41748439188b104c9d79f6be573b',
]
const weights={
  qwen:[
    ['config.json',912,'8a04114ba59cc42b47d804d35d1d5c61d746ae4634f41f796768c6e302d39b9e'],
    ['generation_config.json',219,'9e9e031ae8bca36eefcdcdd0b35d83c61baa01e31d68d5f5a961c9ca1a4b95bf'],
    ['tokenizer_config.json',10369,'7c5194eecfd95a4dcbd6b4b502af785d2541fd65a388d1cae7ad43693c67b802'],
    ['tokenizer.json',9117040,'e7a95fce95bf5b0946d0ddb3f9d7caa030b7e850bbe92b0edb26bcf563e9f3d5'],
    ['onnx/model_quantized.onnx',617687575,'ccf8734e59fdf7475b2dc0c117005e267a3a08342c1d951e0a79f0bce57bf62a']
  ],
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
  const repo=size==='qwen'?'onnx-community/Qwen3-0.6B-ONNX/':'onnx-community/whisper-'+size+'/'
  const data=size==='qwen'?weights.qwen:[...weights[size],['preprocessor_config.json',339,'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d'],
    ['tokenizer.json',2480466,'27fc476bfe7f17299480be2273fc0608e4d5a99aba2ab5dec5374b4482d1a566']]
  return [...(size==='qwen'?shared.slice(1):shared),...data.map(([name,n,hash])=>[repo+name,n,hash,'https://huggingface.co/'+repo+'resolve/'+revisions[size]+'/'+name])]
    .flatMap(([path,bytes,hash,remote])=>{
      const item={path,bytes,hash,url:remote||runtime+path,key:key(hash)}
      if(size!=='qwen'||!path.endsWith('.onnx'))return [item]
      return hashes.map((h,i)=>({...item,key:key(h),hash:h,offset:i*piece,bytes:Math.min(piece,bytes-i*piece)}))
    })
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
  const headers=item.offset===undefined?{}:{Range:'bytes='+item.offset+'-'+(item.offset+item.bytes-1)}
  const response=await fetch(url,{headers,signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store'})
  if(item.offset!==undefined&&response.status!==206){
    await response.body?.cancel()
    throw Error('Сервер модели не поддержал частичную загрузку.')
  }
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
  // Store the model-specific config first, so interrupted installs can be removed.
  queue.sort((a,b)=>Number(b.path.endsWith('/config.json'))-Number(a.path.endsWith('/config.json')))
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
export async function inventory(){
  const cache=await caches.open(cacheName)
  const stored=new Set((await cache.keys()).map(r=>r.url))
  return Object.keys(weights).map(id=>{
    const all=files(id),missing=all.filter(item=>!stored.has(item.key))
    const sum=items=>items.reduce((n,item)=>n+item.bytes,0)
    const installed=all.some(item=>item.path.includes('/')&&!/\/(preprocessor_config|tokenizer)\.json$/.test(item.path)&&stored.has(item.key))
    return {id,total:sum(all),remaining:sum(missing),installed}
  })
}
export async function removeModels(ids){
  const cache=await caches.open(cacheName)
  const keep=new Set()
  for(const item of await inventory()){
    if(!ids.includes(item.id)&&item.installed)for(const f of files(item.id))keep.add(f.key)
  }
  for(const id of ids)for(const f of files(id))if(!keep.has(f.key))await cache.delete(f.key)
}
export async function clearModels(){
  await removeModels(['base','small'])
}
export async function modelFiles(size){
  const cache=await caches.open(cacheName)
  const assets=files(size)
  return {
    async match(url){
      const path=new URL(url,import.meta.url).pathname.split('/models/').pop()
      const parts=assets.filter(f=>f.path===path)
      if(!parts.length)return undefined
      if(parts.length===1)return cache.match(parts[0].key)
      let i=0
      return new Response(new ReadableStream({
        async pull(controller){
          const part=parts[i++],res=await cache.match(part.key)
          if(!res)throw Error('Загрузите недостающие части модели.')
          controller.enqueue(new Uint8Array(await res.arrayBuffer()))
          if(i===parts.length)controller.close()
        }
      }),{headers:{'Content-Length':String(parts.reduce((n,f)=>n+f.bytes,0))}})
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
  return (await inventory()).some(m=>m.id!=='qwen'&&m.installed)
}
