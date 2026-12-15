// node --experimental-strip-types research/handwriting/compare-samples.mjs
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {handwritingSample} from '../../apps/vue/src/handwriting/samples.ts'

function combinations(line){
  const result=[]
  for(const word of line.toLowerCase().match(/\p{Script=Cyrillic}+/gu)??[]){
    for(let i=0;i<word.length-1;i++){
      result.push(word.slice(i,i+2))
      if(i+2<word.length)result.push(word.slice(i,i+3))
    }
  }
  return result
}

for(const file of ['medical-lecture','survey-notes','workshop-report']){
  const text=(await readFile(new URL('long-texts/'+file+'.txt',import.meta.url),'utf8')).normalize('NFC')
  const group=handwritingSample(text).groups.find(g=>g.label==='Кириллица')
  const grams=combinations(text)
  function covered(line){
    const shown=new Set(combinations(line))
    return grams.filter(g=>shown.has(g)).length
  }
  // Same 23-character limit, whole words and one space between words.
  let first=''
  for(const word of text.match(/\p{Script=Cyrillic}+/gu)){
    const next=(first+' '+word).trim()
    if(next.length>23)break
    first=next
  }
  assert.equal(group.covered,covered(group.line))
  assert.equal(group.total,grams.length)
  console.log(file,grams.length,first,covered(first),group.line,group.covered)
}
