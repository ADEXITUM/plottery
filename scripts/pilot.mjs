// Development launcher only. The web gateway and API are independent processes.
import {execFileSync,spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {startWeb} from '../deploy/web.mjs'
const root=fileURLToPath(new URL('..',import.meta.url))
const exe=fileURLToPath(new URL('../build/plottery-api'+(process.platform==='win32'?'.exe':''),import.meta.url))
execFileSync('go',['-C','apps/server','build','-o',exe,'./cmd/api'],{cwd:root,stdio:'inherit'})
const port=Number(process.env.WEB_PORT||4320)
const origin=process.env.PLOTTERY_ORIGIN||'http://127.0.0.1:'+port
const apiPort=Number(process.env.API_PORT||4322)
const api=spawn(exe,['-port='+apiPort,'-origin='+origin],{cwd:root,stdio:['ignore','pipe','inherit'],windowsHide:true})
const done=once(api,'exit')
const stop=()=>api.kill()
process.once('exit',stop)
process.once('SIGINT',stop)
process.once('SIGTERM',stop)
const ready=once(api.stdout,'data')
api.stdout.pipe(process.stdout)
await Promise.race([ready,done.then(()=>{throw Error('API startup failed')})])
const web=await startWeb({port,origin,apiPort})
console.log('Plottery · '+web.url)
const [code]=await done
await web.close()
process.exitCode=code??0
