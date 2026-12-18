import {createHash} from 'node:crypto'
import {readdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const vue=fileURLToPath(new URL('../apps/vue',import.meta.url))
const dir=process.argv.includes('--archive')?join(vue,'../../build/pilot/archive')
  :join(vue,process.argv.includes('--internal')?'dist-internal':'dist')
copyFileSync(join(vue,'src/plotter/generated/go-license.txt'),join(dir,'assets/go-license.txt'))
const manifest={}
for(const file of readdirSync(dir,{recursive:true,withFileTypes:true})){
  if(!file.isFile()||file.name==='sw.js')continue
  const path=join(file.parentPath,file.name)
  manifest[path.slice(dir.length+1).replaceAll('\\','/')]=createHash('sha256').update(readFileSync(path)).digest('hex')
}
const entries=JSON.stringify(manifest)
const source=readFileSync(join(vue,'dev/offline-worker.js'),'utf8')
const version=createHash('sha256').update(entries).update(source).digest('hex')
writeFileSync(join(dir,'sw.js'),'const version="'+version+'", manifest='+entries+'\n'+source)
console.log('Offline bundle:',Object.keys(manifest).length,'files',version.slice(0,12))
