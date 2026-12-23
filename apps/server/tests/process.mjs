import {spawn,execFileSync} from 'node:child_process'
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('..',import.meta.url))
const exe=join(root,'../../build/test-api'+(process.platform==='win32'?'.exe':''))
export function buildAPI(){
 execFileSync('go',['build','-tags','fixture','-o',exe,'./cmd/api'],{cwd:root})
}
if(import.meta.main)buildAPI()

export async function copyLedger(from,to){
 try{execFileSync(exe,['backup',from,to],{stdio:'pipe'})}
 catch(e){if(existsSync(to))e.code='EEXIST';throw e}
}
export async function startAPI({filename,origin='http://127.0.0.1:0',owner='owner@example.test',failure=false,monitor,log,at}={}){
 const dir=mkdtempSync(join(tmpdir(),'plottery-api-'))
 const mail=join(dir,'messages'),clock=join(dir,'clock')
 const setTime=n=>writeFileSync(clock,String(n))
 if(at)setTime(at)
 const child=spawn(exe,['-port=0','-origin='+origin,'-db='+(filename??join(dir,'test.sqlite')),'-owner='+owner],{windowsHide:true,env:{
 ...process.env,TEST_OFFSET:at===undefined?'1':'0',TEST_CLOCK:clock,TEST_MAIL:mail,TEST_FAILURE:failure?'1':'0',
 PLOTTERY_OPS:monitor?'1':'0',PLOTTERY_OPS_DIR:monitor?.directory??dir,PLOTTERY_TELEGRAM:'0'
 },stdio:['ignore','pipe','inherit']})
 const kill=()=>child.kill()
 process.on('exit',kill)
 const lines=createInterface({input:child.stdout})
 const port=await new Promise((resolve,reject)=>{
   child.once('error',reject)
   child.once('exit',code=>reject(Error('API stopped '+code)))
   lines.on('line',s=>{
     if(s.startsWith('API '))resolve(Number(s.split(':').at(-1)))
     else if(s.startsWith('{'))log?.(JSON.parse(s))
   })
 })
 let closed=false
 return {port,url:'http://127.0.0.1:'+port+'/',setTime,
 inbox:{get(email){return readFileSync(mail,'utf8').trim().split('\n').reverse().find(x=>x.startsWith(email+' '))?.split(' ')[1]}},
 async close(){
   if(closed)return
   closed=true;process.off('exit',kill)
   if(child.exitCode===null&&child.signalCode===null){const done=once(child,'exit');kill();await done}
   rmSync(dir,{recursive:true,force:true,maxRetries:4})
 }}
}
