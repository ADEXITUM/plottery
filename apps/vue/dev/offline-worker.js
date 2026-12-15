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

// A new navigation gets the newest complete bundle. Existing windows continue
// reading their own bundle, including lazy imports, until they navigate.
const registry='plottery-clients:'+scope
const record=new URL('__versions__',scope).href
let routes
async function readRoutes(){
  const stored=await (await caches.open(registry)).match(record)
  return stored?stored.json():{clients:{}}
}
async function activate(){
  const previous=await readRoutes()
  const names=(await caches.keys()).filter(name=>name.startsWith(prefix)&&name!==current)
  // Releases predating the registry left one active cache.
  const prior=previous.active??names.at(-1)
  const clients=await self.clients.matchAll({type:'all',includeUncontrolled:true})
  const pins={}
  for(const client of clients){
    if(!client.url.startsWith(scope))continue
    const name=previous.clients[client.id]??prior
    if(name&&names.includes(name))pins[client.id]=name
  }
  const state={active:current,clients:pins}
  await (await caches.open(registry)).put(record,Response.json(state))
  routes=Promise.resolve(state)
  await self.clients.claim()
  const retained=new Set(Object.values(pins))
  await Promise.all(names.filter(name=>!retained.has(name)).map(name=>caches.delete(name)))
}
async function bundle(id){
  const state=await (routes??=readRoutes())
  return state.clients[id]??current
}
self.addEventListener('install',event=>event.waitUntil(install().then(()=>self.skipWaiting())))
self.addEventListener('activate',event=>event.waitUntil(activate()))
self.addEventListener('message',event=>{
  if(event.data!=='plottery-version'||!event.source)return
  event.waitUntil(bundle(event.source.id).then(name=>{
    event.source.postMessage({kind:'plottery-version',update:name!==current})
  }))
})
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET'||!request.url.startsWith(scope))return
  const url=new URL(request.url)
  url.search=''
  const asset=url.href===scope?index:url.href
  event.respondWith((async()=>{
    const name=request.mode==='navigate'?current:await bundle(event.clientId)
    const hit=await caches.match(asset,{cacheName:name})
    if(hit)return hit
    // Dedicated workers can have their own client ID. A content-hashed WASM
    // or module belonging to their parent can still live in a retained cache.
    if(!assets.has(asset)&&asset.startsWith(scope+'assets/')){
      const state=await routes
      for(const old of new Set(Object.values(state?.clients??{}))){
        const response=await caches.match(asset,{cacheName:old})
        if(response)return response
      }
    }
    return fetch(request)
  })())
})
