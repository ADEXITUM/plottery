// Serve only the public build and the exact protected files authorized by the API.
import {createServer,request} from 'node:http'
import {createReadStream,readdirSync} from 'node:fs'
import {extname,join,relative,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const project=resolve(fileURLToPath(new URL('..',import.meta.url)))
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css',
  '.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.png':'image/png',
  '.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff','.txt':'text/plain; charset=utf-8'}

// Build the routing table once. No paths supplied by clients reach the filesystem.
function files(){
  const routes=new Map()
  for(const edition of ['demo','pro','admin','archive']){
    const root=join(project,'build/pilot',edition)
    const prefix=edition==='demo'?'/':'/'+edition+'/'
    for(const entry of readdirSync(root,{recursive:true,withFileTypes:true})){
      if(!entry.isFile())continue
      const file=join(entry.parentPath,entry.name)
      const path=prefix+relative(root,file).replaceAll('\\','/')
      routes.set(path,{edition,file})
      if(path===prefix+'index.html')routes.set(prefix,{edition,file})
    }
    if(!routes.has(prefix))throw Error('Соберите '+edition+' командой npm run build:pilot')
  }
  return routes
}


export async function startWeb({port=4320,host='127.0.0.1',origin,apiPort=4322}={}){
  const routes=files()
  const server=createServer((req,res)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; connect-src 'self' blob: data:")
    const fail=(code,message)=>res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'}).end(message)
    const redirect=target=>res.writeHead(303,{Location:target}).end()

    if(req.url==='/healthz'&&req.method==='GET')return proxy(req.url)
    if(req.headers.host!==new URL(origin).host)return fail(400,'Неверный адрес стенда')
    const path=req.url.split('?')[0]
    function proxy(target,authorized){
      const headers={...req.headers,connection:'close'}
      if(authorized){
        delete headers['content-length']
        delete headers['transfer-encoding']
      }
      const call=request({host:'127.0.0.1',port:apiPort,path:target,headers,method:authorized?'GET':req.method},reply=>{
        if(authorized&&reply.statusCode===204){
          reply.resume()
          if(reply.headers['set-cookie'])res.setHeader('Set-Cookie',reply.headers['set-cookie'])
          authorized()
          return
        }
        res.writeHead(reply.statusCode,reply.headers)
        reply.on('error',()=>res.destroy()).pipe(res)
      })
      call.setTimeout(30000,()=>call.destroy())
      call.on('error',()=>res.headersSent?res.destroy():fail(502,'API недоступен'))
      if(authorized)call.end()
      else req.pipe(call)
    }
    if(path.startsWith('/api/'))return proxy(req.url)
    if(!['GET','HEAD'].includes(req.method))return fail(405,'Метод недоступен')
    if(['/pro','/admin','/studio','/plotters','/partners'].includes(path))return redirect(path+'/'+req.url.slice(path.length))
    const item=routes.get(['/studio/','/plotters/','/partners/'].includes(path)?'/':path)
    if(!item)return fail(404,'Страница не найдена')
    const {edition,file}=item
    function serve(){
      res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream')
      if(req.method==='HEAD')return res.end()
      createReadStream(file).on('error',()=>res.destroy()).pipe(res)
    }
    if(edition==='demo'&&extname(file)!=='.html')return serve()
    const studio=path==='/studio/'&&!new URL(req.url,origin).searchParams.has('sample')
    proxy('/internal/asset?edition='+(studio?'studio':edition)+'&index='+Number(path.endsWith('/')),serve)
  })
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok))
  origin??='http://'+host+':'+server.address().port
  return {url:origin+'/',setAPI(value){apiPort=value},close:()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})}
}

if(import.meta.main){
  const web=await startWeb({port:Number(process.env.WEB_PORT||4320),apiPort:Number(process.env.API_PORT||4322),origin:process.env.PLOTTERY_ORIGIN})
  console.log(web.url)
}
