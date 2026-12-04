import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
const execAgent=promisify(execFile)

// The serial connection belongs to one tab. Only the local studio can send
// the fixed manual operations. The agent validates the physical coordinates.
export function carriagePlugin() {
  function attach(server) {
    let owner,child,pending,lastError='',timer
    function finish(proc,error) {
      if(proc!==child) return
      clearTimeout(timer)
      pending?.reject(new Error(error));pending=undefined;child=undefined;owner=undefined
    }
    function idleClose() {
      clearTimeout(timer)
      if(child) {timer=setTimeout(()=>child?.stdin.end(),120000);timer.unref()}
    }
    server.httpServer?.once('close',()=>child?.stdin.end())
    server.middlewares.use('/api/carriage',async(req,res)=>{
      const reply=(code,value)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value))}
      const host=req.headers.host??'',token=req.headers['x-plottery-session']
      const local=/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)
      if(req.method!=='POST'||!local||req.headers.origin!=='http://'+host||typeof token!=='string'||!/^[-\w]{24,80}$/.test(token))
        return reply(403,{ok:false,error:'Управление доступно в локальной студии.'})
      try {
        let raw=''
        for await(const chunk of req){raw+=chunk;if(raw.length>4096)throw Error('Слишком длинный запрос.')}
        const r=JSON.parse(raw)
        const exe=join(process.env.LOCALAPPDATA??'','Plottery','bin','plottery-agent.exe')
        if(r.action==='corners'||r.action==='saveCorners') {
          if(!/^COM[1-9]\d{0,2}$/i.test(r.port)) throw Error('Укажите USB-порт плоттера.')
          const args=['corners','-port',r.port]
          if(r.action==='saveCorners') {
            if(child) throw Error('Для изменения углов закройте соединение с кареткой.')
            if(!Number.isFinite(r.width)||!Number.isFinite(r.height)||r.width<=0||r.height<=0) throw Error('Укажите полный ход обеих осей в миллиметрах.')
            args.push('-travel',r.width+','+r.height)
          }
          const {stdout}=await execAgent(exe,args,{windowsHide:true,timeout:5000})
          return reply(200,{ok:true,...JSON.parse(stdout)})
        }
        if(pending || (child && owner!==token)) return reply(409,{ok:false,error:'Каретка занята в другом окне или выполняет движение.'})
        if(!child) {
          if(r.action!=='bind') return reply(409,{ok:false,error:'Соединение закрыто. Привяжите поднятый кончик заново.',closed:true})
          if(!/^COM[1-9]\d{0,2}$/i.test(r.port)) throw Error('Укажите порт, например COM3.')
          const proc=spawn(exe,['manual','-port',r.port],{stdio:['pipe','pipe','pipe'],windowsHide:true})
          child=proc;owner=token;lastError=''
          proc.stderr.setEncoding('utf8');proc.stderr.on('data',part=>{lastError=(lastError+part).slice(-1024)})
          const output=createInterface({input:proc.stdout})
          output.on('line',line=>{
            if(proc!==child||!pending)return
            try{pending.resolve(JSON.parse(line))}catch{pending.reject(Error('Не удалось прочитать ответ агента.'))}
            pending=undefined
          })
          proc.on('error',e=>finish(proc,e.message))
          proc.on('close',()=>finish(proc,lastError.trim()||'Агент завершил сеанс.'))
          proc.stdin.on('error',e=>finish(proc,e.message))
        }
        clearTimeout(timer)
        const result=await new Promise((resolve,reject)=>{
          pending={resolve,reject};child.stdin.write(JSON.stringify(r)+'\n')
        })
        if(r.action==='close'||result.closed) child?.stdin.end()
        else idleClose()
        reply(200,result)
      } catch(e){reply(400,{ok:false,error:e.message,closed:!child})}
    })
  }
  return {name:'local-btwriter',configureServer:attach,configurePreviewServer:attach}
}
