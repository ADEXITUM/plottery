import {createServer} from 'node:http'
import {createReadStream, mkdirSync, readdirSync} from 'node:fs'
import {extname,join,relative,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {createAccess} from './access/index.mjs'

const project=fileURLToPath(new URL('../../../',import.meta.url))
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

export async function startPilot({filename,adminEmail,sendCode,port=0,now}){
  const routes=files()
  let origin,access
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Cross-Origin-Opener-Policy','same-origin')
    res.setHeader('Cross-Origin-Embedder-Policy','require-corp')
    res.setHeader('Cross-Origin-Resource-Policy','same-origin')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"frame-ancestors 'none'; base-uri 'none'; object-src 'none'; connect-src 'self' blob: data:")
    const fail=(code,message)=>res.writeHead(code,{'Content-Type':'text/plain; charset=utf-8'}).end(message)
    const redirect=target=>res.writeHead(303,{Location:target}).end()
    try{
      if('http://'+req.headers.host!==origin)return fail(400,'Неверный адрес стенда')
      if(await access.handler(req,res))return
      if(!['GET','HEAD'].includes(req.method))return fail(405,'Метод недоступен')
      const path=req.url.split('?')[0]
      if(path==='/pro'||path==='/admin')return redirect(path+'/')
      const item=routes.get(path)
      if(!item)return fail(404,'Страница не найдена')
      const {edition,file}=item
      if(edition!=='demo'){
        const allowed=edition==='admin'?access.isAdmin(req):edition==='archive'?!!access.ownerId(req):access.canUsePro(req)
        if(!allowed){
          const user=access.ownerId(req)
          if(path.endsWith('/')&&(!user||edition==='pro'))return redirect('/?account='+edition)
          return fail(user?403:401,user?'Нет доступа':'Войдите по электронной почте')
        }
      }
      res.setHeader('Content-Type',mime[extname(file)]??'application/octet-stream')
      if(req.method==='HEAD')return res.end()
      createReadStream(file).on('error',()=>res.destroy()).pipe(res)
    }catch{
      if(!res.headersSent)fail(500,'Ошибка локального стенда')
      else res.destroy()
    }
  })
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok))
  origin='http://127.0.0.1:'+server.address().port
  try{access=createAccess({filename,origin,adminEmail,sendCode,now})}
  catch(error){server.close();throw error}
  return {url:origin+'/',async close(){
    await new Promise(done=>{server.close(done);server.closeAllConnections()})
    access.close()
  }}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const local=join(project,'local/pilot')
  mkdirSync(local,{recursive:true})
  const adminEmail='owner@example.test'
  const pilot=await startPilot({port:4320,filename:join(local,'access.sqlite'),adminEmail,
    sendCode:async({email,code})=>console.log('Тестовая почта ·',email,code)})
  console.log('Локальный стенд ·',pilot.url,'· владелец',adminEmail,'· введите тестовый email, код появится здесь. Денег не принимаем.')
  process.once('SIGINT',()=>void pilot.close())
}
