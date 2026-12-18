import {preview} from 'vite'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {access} from 'node:fs/promises'

await access('dist/sw.js')
const host='127.0.0.1'
const server=await preview({preview:{host,port:0,strictPort:true}})
const url='http://'+host+':'+server.httpServer.address().port+'/'
async function check(name){
  console.log('Chrome · '+name)
  const child=spawn(process.execPath,['tests/browser/'+name+'.mjs',url],{stdio:'inherit'})
  const [code]=await once(child,'exit')
  if(code!==0)throw Error(name+' failed')
}
try{
  for(const name of ['first-session','web-print','web-data','offline','fragments','transforms','notes','studio','web-series','web-usb',
    'sample-workshop','sample-geometry','sample-data','sample-sim'])await check(name)
}finally{
  await server.close()
}
