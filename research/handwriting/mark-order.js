// Compare identical pen geometry with different scheduling of built-in ё/й marks.
import {runCase,notebook,texts} from './measure.js'

const svgGroup=()=>document.createElementNS('http://www.w3.org/2000/svg','g')

function geometry(flow){
  return Array.from(flow.querySelectorAll('path'),path=>{
    const transforms=[]
    for(let node=path;node!==flow;node=node.parentElement){
      const transform=node.getAttribute('transform')
      if(transform)transforms.push(transform)
    }
    return JSON.stringify([path.getAttribute('d'),...transforms])
  }).sort().join('\n')
}

function schedule(scope,reverse,selected){
  return (flow,lines,text)=>{
    const before=geometry(flow),pageMarks=[]
    for(const [i,row] of [...flow.children].entries()){
      const glyphs=[...row.querySelectorAll('g.letter-hit')],line=lines[i]
      const source=text.slice(line.offsets[0],line.offsets.at(-1))
      let index=0,pending=[],last,backwards=reverse
      function finishWord(){
        if(scope==='word'&&pending.length){
          last.after(...(backwards?pending.reverse():pending))
          pending=[]
        }
      }
      let position=line.offsets[0]
      for(const ch of Array.from(source)){
        const at=position
        position+=ch.length
        if(!/\p{L}/u.test(ch))finishWord()
        if(/\s/u.test(ch))continue
        const glyph=glyphs[index++]
        last=glyph
        const count=/[Ёё]/u.test(ch)?2:/[Йй]/u.test(ch)?1:0
        if(!count||(selected&&!selected.has(at)))continue
        backwards=selected?selected.get(at):reverse
        const paths=[...glyph.querySelectorAll('path')]
        if(paths.length<=count)throw Error('No main glyph for '+ch)
        for(const mark of paths.slice(-count)){
          const group=svgGroup()
          group.setAttribute('transform',glyph.getAttribute('transform'))
          group.append(mark)
          pending.push(group)
        }
      }
      if(index!==glyphs.length)throw Error('Cannot map glyphs to source')
      finishWord()
      if(scope==='line')row.append(...(reverse?pending.reverse():pending))
      if(scope==='page'&&pending.length){
        const layer=row.cloneNode(false)
        layer.append(...(reverse?pending.reverse():pending))
        pageMarks.push(layer)
      }
    }
    flow.append(...(reverse?pageMarks.reverse():pageMarks))
    if(geometry(flow)!==before)throw Error('Stroke or its transform changed during reordering')
  }
}

export function compareMarkOrder(doc,profile){
  if(profile.personalForms&&Object.keys(profile.personalForms).some(ch=>/[ёЁйЙ]/u.test(ch)))
    throw Error('This study identifies marks only on built-in ё and й')
  const baseline=runCase(doc,profile),rows=[]
  function record(scope,result){
    if(result.pages!==baseline.pages||result.firstStroke.some((x,i)=>x!==baseline.firstStroke[i]))
      throw Error('Page count or first stroke changed')
    rows.push({scope,touches:result.touches,inkMm:result.ink,travelMm:result.travel,
      extraClearanceTrips:result.high,seconds:result.seconds,savedSeconds:baseline.seconds-result.seconds})
  }
  record('immediate',baseline)
  for(const scope of ['word','line','page']){
    record(scope+'-forward',runCase(doc,profile,schedule(scope,false)))
    record(scope+'-reverse',runCase(doc,profile,schedule(scope,true)))
  }
  let best=baseline,selected=new Map(),selectedWords=0
  for(const word of doc.text.matchAll(/\p{L}+/gu)){
    const positions=[...word[0].matchAll(/[ЁёЙй]/gu)].map(mark=>word.index+mark.index)
    if(!positions.length)continue
    let winner
    for(const reverse of positions.length===1&&/[йЙ]/u.test(doc.text[positions[0]])?[false]:[false,true]){
      const candidate=new Map(selected)
      for(const at of positions)candidate.set(at,reverse)
      const trial=runCase(doc,profile,schedule('word',false,candidate))
      if(trial.seconds<best.seconds-.0001){best=trial;winner=candidate}
    }
    if(winner){selected=winner;selectedWords++}
  }
  record('select-per-word',best)
  return {pages:baseline.pages,selectedWords,rows}
}

export function wordExamples(){
  const profile={...window.PocherkPen.families.round,family:'round',seed:17,forms:{},joins:100}
  return Object.fromEntries(['майка','май','берёза','даёт','поймём','ёлка','чай','чаёк'].map(text=>
    [text,compareMarkOrder({...notebook,text},profile)]))
}

export function corpusExample(family='round',seed=17,joins=window.PocherkPen.families[family].joins){
  const profile={...window.PocherkPen.families[family],family,seed,forms:{},joins}
  return compareMarkOrder({...notebook,text:texts.bank},profile)
}
