import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const cwd=fileURLToPath(new URL('../apps/go',import.meta.url))
const out=join(cwd,'../vue/src/plotter/generated')
const env={...process.env,GOOS:'js',GOARCH:'wasm',CGO_ENABLED:'0'}
const go=(...args)=>execFileSync('go',args,{cwd,env,encoding:'utf8'})
const root=go('env','GOROOT').trim()
mkdirSync(out,{recursive:true})
go('build','-trimpath','-ldflags=-s -w','-o',join(out,'plotter.wasm'),'./cmd/webstudio')
copyFileSync(join(root,'lib/wasm/wasm_exec.js'),join(out,'wasm_exec.js'))
copyFileSync(join(root,'LICENSE'),join(out,'go-license.txt'))
