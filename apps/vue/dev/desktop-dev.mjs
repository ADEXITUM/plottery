import {execFileSync,spawn} from 'node:child_process'
import {mkdtemp,rmdir,unlink} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createServer} from 'vite'

const host='127.0.0.1',vitePort=4180,desktopPort=4181
const server=await createServer({
  server:{
    host,port:vitePort,strictPort:true,
    origin:`http://wails.localhost:${desktopPort}`,
    hmr:{host,clientPort:vitePort},
  },
})
const directory=await mkdtemp(join(tmpdir(),'plottery-dev-'))
const executable=join(directory,'Plottery-dev.exe')
try {
  const modulePath=fileURLToPath(new URL('../../go/',import.meta.url))
  execFileSync('go',['-C',modulePath,'build','-tags','dev,desktop','-o',executable,'./cmd/plottery'],{stdio:'inherit'})
  await server.listen()
  const child=spawn(executable,[],{
    stdio:'inherit',
    env:{...process.env,PLOTTERY_DESKTOP_DEV:'1',devserver:`${host}:${desktopPort}`,frontenddevserverurl:`http://${host}:${vitePort}`},
  })
  const stop=()=>child.kill()
  process.once('SIGINT',stop)
  process.once('SIGTERM',stop)
  try {
    process.exitCode=await new Promise((resolve,reject)=>{
      child.once('error',reject)
      child.once('exit',code=>resolve(code??0))
    })
  } finally {
    process.removeListener('SIGINT',stop)
    process.removeListener('SIGTERM',stop)
  }
} finally {
  await server.close()
  await unlink(executable).catch(error=>{if(error.code!=='ENOENT')throw error})
  await rmdir(directory)
}
