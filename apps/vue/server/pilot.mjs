import {instrument,operations,telegram} from './operations.mjs'
import {createServer} from 'node:http'
import {createReadStream,mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs'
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

export async function startPilot({filename,adminEmail,sendCode,port=0,now,log=()=>{},monitor,httpsLocal=false}){
  const routes=files()
  const http=instrument(log)
  let origin,access,ops,timer
  const server=createServer(async(req,res)=>{
    http.begin(req,res)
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
      if(monitor&&req.url==='/internal/metrics'&&req.method==='GET'&&req.headers.host==='127.0.0.1:'+server.address().port&&!req.headers.origin){
        const metrics={...http.metrics(),...ops?.metrics()}
        return res.writeHead(200,{'Content-Type':'text/plain; version=0.0.4; charset=utf-8'})
          .end(Object.entries(metrics).map(([name,value])=>'plottery_'+name+' '+value+'\n').join(''))
      }
      if(req.url==='/healthz'&&req.method==='GET'){
        access.db.prepare('SELECT 1 FROM accounts LIMIT 1').get()
        return res.writeHead(200,{'Content-Type':'application/json'}).end('{"ok":true}')
      }
      if((httpsLocal?'https://':'http://')+req.headers.host!==origin)return fail(400,'Неверный адрес стенда')
      if(await access.handler(req,res))return
      if(!['GET','HEAD'].includes(req.method))return fail(405,'Метод недоступен')
      const path=req.url.split('?')[0]
      if(path==='/pro'||path==='/admin')return redirect(path+'/')
      const item=routes.get(path)
      if(!item)return fail(404,'Страница не найдена')
      const {edition,file}=item
      if(edition==='demo'&&extname(file)==='.html')access.visit(req,res)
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
  origin=httpsLocal?'https://localhost:8443':'http://127.0.0.1:'+server.address().port
  try{access=createAccess({filename,origin,adminEmail,sendCode,now,
    operationsStatus:()=>ops?{...ops.metrics(),telegram:!!monitor.send}:null})}
  catch(error){server.close();throw error}
  if(monitor){
    const check=async()=>{
      try{
        ops??=operations({...monitor,filename,db:access.db,http,log,now})
        await ops.tick()
      }catch{log({kind:'monitor',status:'failed'})}
    }
    await check()
    timer=setInterval(check,60000)
  }
  return {url:origin+'/',port:server.address().port,async close(){
    clearInterval(timer)
    await new Promise(done=>{server.close(done);server.closeAllConnections()})
    await ops?.idle()
    access.close()
  }}
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const local=join(project,'local/pilot')
  mkdirSync(local,{recursive:true})
  const adminEmail='owner@example.test'
  const log=data=>console.log(JSON.stringify({at:new Date().toISOString(),...data}))
  const compose=process.env.PLOTTERY_LOCAL_TLS==='1'
  const directory=join(local,'ops')
  const secret=name=>readFileSync('/run/secrets/'+name,'utf8').trim()
  const send=process.env.PLOTTERY_TELEGRAM==='1'?telegram(secret('tg_token'),secret('tg_chat')):undefined
  const monitor=process.env.PLOTTERY_OPS==='0'?undefined:{directory,send}
  const verbose=compose||process.env.PLOTTERY_OPS==='1'
  const pilot=await startPilot({
    port:4320,httpsLocal:compose,monitor,filename:join(local,'access.sqlite'),adminEmail,
    log:row=>{if(verbose||row.kind!=='http')log(row)},
    async sendCode({email,code}){
      if(compose)writeFileSync('/run/pilot-mail/latest',email+' '+code,{mode:0o600})
      else console.error('Тестовая почта ·',email,code)
    }
  })
  if(!compose)console.log('Локальный стенд ·',pilot.url,'· владелец',adminEmail,'· введите тестовый email, код появится здесь. Денег не принимаем.')
  process.once('SIGINT',()=>void pilot.close())
}
