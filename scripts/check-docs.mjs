// Validate repository-local inline links and simple Markdown heading anchors.
import {execFileSync} from 'node:child_process'
import {existsSync,readFileSync} from 'node:fs'
import {posix} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const files=new Set(execFileSync('git',['ls-files','-co','--exclude-standard','-z'],{cwd:root,encoding:'utf8'})
  .split('\0').filter(path=>path&&existsSync(posix.join(root,path))))
const docs=new Map(),directories=new Set(['.'])
for(const path of files){
  for(let dir=posix.dirname(path);dir!=='.';dir=posix.dirname(dir))directories.add(dir)
  if(!path.endsWith('.md'))continue
  const lines=readFileSync(posix.join(root,path),'utf8').split(/\r?\n/)
  const headings=new Set(),links=[]
  let fence=false
  for(const [index,line] of lines.entries()){
    if(/^\s*```/.test(line))fence=!fence
    if(fence)continue
    if(/^#+ /.test(line))headings.add(line.toLowerCase().replace(/^#+ /,'')
      .replace(/[^\p{L}\p{N}_ -]/gu,'').trim().replaceAll(' ','-'))
    for(const match of line.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)){
      if(!/^(?:[a-z]+:|\/\/)/i.test(match[1]))links.push({line:index+1,target:match[1]})
    }
  }
  docs.set(path,{headings,links})
}
let checked=0
for(const [path,{links}] of docs){
  for(const {line,target} of links){
    const [file,anchor]=decodeURI(target).split('#')
    const resolved=file?posix.join(posix.dirname(path),file).replace(/\/$/,''):path
    checked++
    if(!files.has(resolved)&&!directories.has(resolved)||
      (anchor&&docs.has(resolved)&&!docs.get(resolved).headings.has(anchor))){
      console.error(path+':'+line+' — '+target)
      process.exitCode=1
    }
  }
}
console.log('Markdown files: '+docs.size+', local links: '+checked)
