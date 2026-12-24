import {build,preview} from 'vite'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {access} from 'node:fs/promises'

async function run(...args){
  const child=spawn(process.execPath,args,{stdio:'inherit'})
  const [code]=await once(child,'exit')
  if(code!==0)throw Error(args[0]+' failed')
}
async function suite(outDir,names){
  const host='127.0.0.1'
  const server=await preview({build:{outDir},preview:{host,port:0,strictPort:true}})
  const url='http://'+host+':'+server.httpServer.address().port+'/'
  try{
    for(const name of names){
      console.log('Chrome · '+name)
      await run('tests/browser/'+name+'.mjs',url)
    }
  }finally{await server.close()}
}
await access('dist/sw.js')
await suite('dist',['sample-usb'])
// No query parameter or saved preference may enable the simulator in a user build.
process.env.VITE_INTERNAL_SIM='1'
await build({logLevel:'warn',build:{outDir:'dist-internal',reportCompressedSize:false}})
await run('../../scripts/build-offline.mjs','--internal')
await suite('dist-internal',['studio-entry','document-header','paper','writing-toolbar','objects','first-session','web-print','snake-rows','web-data','offline','fragments','document-batch','transforms','notes','studio','web-series','web-usb',
  'sample-workshop','sample-geometry','sample-data','sample-sim'])
