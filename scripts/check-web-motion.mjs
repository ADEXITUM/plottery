import {execFileSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
const cwd=fileURLToPath(new URL('../apps/go',import.meta.url))
const run=(file,args,env=process.env)=>execFileSync(file,args,{cwd,env,encoding:'utf8'})
const dir=mkdtempSync(join(tmpdir(),'plottery-motion-'))
const output=join(dir,'test.wasm')
const capture=text=>text.match(/motion-parity .+/)?.[0]
try{
  const native=capture(run('go',['test','-count=1','-v','-run','^TestMotionParity$','./internal/plotter']))
  const runner=join(run('go',['env','GOROOT']).trim(),'lib/wasm/wasm_exec_node.js')
  run('go',['test','-c','-o',output,'./internal/plotter'],{...process.env,GOOS:'js',GOARCH:'wasm',CGO_ENABLED:'0'})
  // wasm_exec shares a small startup buffer between argv and env. The SIM test
  // needs no host environment (a long Windows PATH alone can overflow it).
  const wasm=capture(run(process.execPath,[runner,output,'-test.v','-test.run','^TestMotionParity$'],{}))
  assert.ok(native)
  assert.equal(wasm,native)
  console.log('Native and WASM match:',native.split(' ')[1],native.match(/"G/g).length,'commands')
}finally{rmSync(dir,{recursive:true,force:true})}
