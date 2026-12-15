export const fallbackText='Тёплый ветер качает ветки. У реки тихо, и слышно, как шумит камыш.'
const scripts=[
  {label:'Кириллица',words:/\p{Script=Cyrillic}+/gu},
  {label:'Латиница',words:/\p{Script=Latin}+/gu},
]

interface Candidate {word:string;grams:string[]}
function cover(text:string,script:typeof scripts[number],limit:number){
  const counts=new Map<string,number>()
  const choices=new Map<string,Candidate>()
  let total=0
  for(const [word] of text.matchAll(script.words)){
    const key=word.toLowerCase()
    const chars=Array.from(key),grams=new Set<string>()
    for(const size of [2,3])for(let i=size;i<=chars.length;i++){
      const gram=chars.slice(i-size,i).join('')
      counts.set(gram,(counts.get(gram)??0)+1)
      total++
      grams.add(gram)
    }
    if(chars.length<=limit&&!choices.has(key))choices.set(key,{word,grams:[...grams]})
  }
  let line='',covered=0
  while(line.length<limit){
    let gain=0,best:Candidate|undefined
    for(const candidate of choices.values()){
      if(line.length+(line?1:0)+candidate.word.length>limit)continue
      const score=candidate.grams.reduce((sum,gram)=>sum+(counts.get(gram)??0),0)
      if(score>gain){gain=score;best=candidate}
    }
    if(!gain||!best)break
    line+=(line?' ':'')+best.word
    covered+=gain
    for(const gram of best.grams)counts.delete(gram)
  }
  return {label:script.label,line,covered,total}
}

export function handwritingSample(input:string){
  const source=input.normalize('NFC').trim()
  const fallback=!/[\p{Script=Cyrillic}\p{Script=Latin}]/u.test(source)
  const text=fallback?fallbackText:source
  const groups=scripts.map(script=>cover(text,script,23)).filter(group=>group.total)
  // Keep the connected excerpt separate from the diagnostic words and their coverage.
  const lines:string[]=[]
  let line=''
  for(const token of text.split(/\s+/u)){
    if(line&&line.length+token.length>23){
      lines.push(line);line=''
      if(lines.length===3)break
    }
    const word=token.length>24?Array.from(token).slice(0,23).join('')+'…':token
    line+=(line?' ':'')+word
  }
  if(line)lines.push(line)
  const words=groups.map(group=>group.line).filter(Boolean)
  return {fallback,groups,paragraph:lines.join('\n'),sample:[...words.filter(word=>!lines.includes(word)),...lines].join('\n')}
}
