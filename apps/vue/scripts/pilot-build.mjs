import {execFileSync} from 'node:child_process'
import {build} from 'vite'
import {copyFileSync} from 'node:fs'
import {resolve} from 'node:path'

process.env.VITE_INTERNAL_SIM='0'
for(const edition of ['demo','pro','admin','archive']){
  if(process.argv[2]&&process.argv[2]!==edition)continue
  console.log('Plottery · '+edition)
  process.env.PLOTTERY_EDITION=edition
  const outDir=resolve('../../build/pilot',edition)
  await build({logLevel:'warn',plugins:[{
    name:'pilot-entry',
    transformIndexHtml:{order:'pre',handler:html=>html.replace('./src/main.ts','./src/pilot/'+edition+'.ts')},
  }],build:{outDir,emptyOutDir:true,reportCompressedSize:false}})
  if(edition==='archive')execFileSync(process.execPath,['../../scripts/build-offline.mjs','--archive'],{stdio:'inherit'})
  else if(edition!=='admin')copyFileSync('src/plotter/generated/go-license.txt',resolve(outDir,'assets/go-license.txt'))
}
