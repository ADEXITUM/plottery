import {spawn} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {access,unlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'

const mac=process.platform==='darwin'
const exe=fileURLToPath(new URL(mac?'../../../build/Plottery.app/Contents/MacOS/Plottery':'../../../build/Plottery.exe',import.meta.url))

export function desktopPrintPlugin() {
  function attach(server) {
    server.middlewares.use('/api/desktop-print',async(req,res)=>{
      const send=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
      const host=req.headers.host??''
      if(req.method!=='POST'||! /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host)||
        !['http://'+host,'https://'+host].includes(req.headers.origin)||req.headers['x-plottery-print']!=='1') {
        return send(403,{error:'Печать доступна в локальной студии.'})
      }
      const id=randomUUID(),path=join(tmpdir(),'plottery-print-'+id+'.json')
      try {
        try{await access(exe)}catch{throw Error('Соберите настольное приложение командой '+(mac?'sh scripts/build-macos.sh':'scripts/build-desktop.cmd')+'.')}
        let length=0
        const chunks=[]
        for await(const chunk of req) {
          length+=chunk.length
          if(length>16*1024*1024)throw Error('Документ превышает 16 МБ.')
          chunks.push(chunk)
        }
        const data=Buffer.concat(chunks),doc=JSON.parse(data.toString('utf8'))
        if(doc.format!=='plottery-document'||doc.version!==1||!doc.records?.document||!Number.isInteger(doc.page)||doc.page<0)throw Error('Некорректная страница документа.')
        await writeFile(path,data,{flag:'wx',mode:0o600})
        const child=spawn(exe,['--browser-print',id],{stdio:'ignore',detached:true})
        await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject)})
        child.unref()
        for(let i=0;i<100;i++) {
          try{await access(path)}catch(e){if(e.code==='ENOENT')return send(200,{ok:true});throw e}
          await delay(150)
        }
        throw Error('Plottery не подтвердил получение страницы. Проверьте, что открыта актуальная версия приложения.')
      }catch(e){send(400,{error:e.message})}
      finally{await unlink(path).catch(()=>{})}
    })
  }
  return {name:'local-desktop-print',configureServer:attach,configurePreviewServer:attach}
}
