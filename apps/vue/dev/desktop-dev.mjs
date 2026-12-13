import {spawn} from 'node:child_process'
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
await server.listen()
try {
  const executable=fileURLToPath(new URL('../../../build/Plottery-dev.exe',import.meta.url))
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
} finally {await server.close()}
