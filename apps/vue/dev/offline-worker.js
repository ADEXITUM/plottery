// version and manifest are generated together after Vite writes all chunks.
const scope=self.registration.scope
const prefix='plottery:'+scope+':'
const current=prefix+version
const index=new URL('index.html',scope).href
const assets=new Map(Object.entries(manifest).map(([path,hash])=>[new URL(path,scope).href,hash]))

async function install(){
  const cache=await caches.open(current)
  const queue=[...assets]
  async function download(){
    while(queue.length){
      const [url,expected]=queue.pop()
      const response=await fetch(url,{cache:'no-store',redirect:'error'})
      if(!response.ok)throw Error(url)
      const hash=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer())
      const hex=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
      if(hex!==expected)throw Error('Несовместимая сборка '+url)
      await cache.put(url,response)
    }
  }
  const results=await Promise.allSettled(Array.from({length:6},download))
  if(results.some(r=>r.status==='rejected')){
    await caches.delete(current)
    throw Error('Не удалось подготовить автономную версию')
  }
}

// Do not skip waiting. A live tab may still need its version of Go or a lazy chunk.
self.addEventListener('install',event=>event.waitUntil(install()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keys=await caches.keys()
  await Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==current).map(k=>caches.delete(k)))
  await self.clients.claim()
})()))
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET')return
  const url=new URL(request.url)
  url.search=''
  const asset=url.href===scope?index:url.href
  if(!assets.has(asset))return
  event.respondWith(caches.open(current).then(async cache=>
    await cache.match(asset)??fetch(request)))
})
