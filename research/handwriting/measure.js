// Browser-side experiment. Run on the repository's Vite origin; no Wails or USB calls.
import {blankState} from '../../apps/vue/src/data/model.ts'
import {typeset} from '../../apps/vue/src/rendering/pages.ts'
import {setPlotterInk} from '../../apps/vue/src/plotter/bed-export.ts'
import {onBed,sheetTransform,placementProblem,inkBounds} from '../../apps/vue/src/plotter/bed.ts'
import {size} from '../../apps/vue/src/data/notebook-paper.ts'
import {sheetJob} from '../../apps/vue/src/plotter/sheet-job.ts'
import passageSource from '../../apps/vue/src/handwriting/runtime/passages.js?raw'

const bed={edge:'none',depth:0}, park=[200,30]
export const notebook={format:'notebook',orientation:'portrait',ruling:'grid',notebookSize:{w:163,h:201},
  cellGrid:{width:5,height:5,left:4,top:2},firstPageSide:'left',redMarginMm:20,handwritingPercent:55,blocks:[]}
export const texts={
  letter:blankState().document.text,
  notes:'Измерим путь и время. Запишем значения в таблицу. Средняя скорость равна отношению пути ко времени. Проверим единицы измерения и сравним результат с ответом. Если ошибка повторится, изменим порядок вычислений.',
  technical:'Опыт 3. Длина 125 мм, время 2,5 с. Запись A1 и B2: 125 / 2,5 = 50. Проверка: 50 × 2,5 = 125. Замер 4: 18 мм; замер 5: 23 мм. Результат повторить 2 раза.',
  yo:'Всё утро Алёна и Семён шли вдоль берёзы. У ёлки сидел ёж. Фёдор считал звёзды, а тётя вела учёт. Все пришли вовремя, и всё получилось. Узнаём, что завтра узнаем ответ.'
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const NS='http://www.w3.org/2000/svg'
const element=tag=>document.createElementNS(NS,tag)
const modes=['base','wordRoute','joins100','lateMarks','joinsLate','withoutYo','simpleForms']
const russianBank=passageSource.split('ru:[')[1].split('en:[')[0]
const paragraphs=[...russianBank.matchAll(/^\s*'([^']+)',$/gm)].map(match=>match[1])
if(paragraphs.length!==12)throw Error('Review the Russian passage bank before comparing runs')
texts.bank=paragraphs.join(' ')

// Only the built-in ё and й (both cases) have marks moved here. Every copied mark retains
// the exact glyph transform; word breaks, punctuation and line endings flush the queue.
function editMarks(flow,lines,text,mode){
  const defer=mode==='lateMarks'||mode==='joinsLate'
  if(!defer&&mode!=='withoutYo')return
  const rows=[...flow.children]
  if(rows.length!==lines.length)throw Error('This experiment expects text-only rows')
  for(const [i,row] of rows.entries()){
    const glyphs=[...row.querySelectorAll('g.letter-hit')]
    const chars=Array.from(text.slice(lines[i].offsets[0],lines[i].offsets.at(-1)))
    let index=0,pending=[],last
    function flush(){if(last&&pending.length)last.after(...pending);pending=[]}
    for(const ch of chars){
      if(/\s/u.test(ch)){flush();continue}
      const glyph=glyphs[index++]
      if(!glyph)throw Error('Missing glyph for '+ch)
      if(!/\p{L}/u.test(ch))flush()
      last=glyph
      const count=/[Ёё]/u.test(ch)?2:defer&&/[Йй]/u.test(ch)?1:0
      if(!count)continue
      const marks=[...glyph.querySelectorAll('path')].slice(-count)
      if(marks.length!==count)throw Error('Unrecognised mark structure: '+ch)
      if(defer){
        const copy=element('g')
        copy.setAttribute('transform',glyph.getAttribute('transform'))
        copy.append(...marks);pending.push(copy)
      }else marks.forEach(mark=>mark.remove())
    }
    flush()
    if(index!==glyphs.length)throw Error('Mismatch between source text and glyphs')
  }
}

function handFor(family,seed,mode){
  const engine=window.PocherkPen
  const profile={...engine.families[family],family,seed,forms:{},locked:[]}
  if(mode==='joins100'||mode==='joinsLate')profile.joins=100
  // Deliberate change of style limited to these lowercase shapes. Use the existing rounded form.
  if(mode==='simpleForms')for(const ch of 'нкт')profile.forms[ch]=[0]
  if(mode==='singlePrint'){
    // Compact experimental block letters. Travel back over the same branches while the pen is down.
    const paths={н:'M4 -20 L3.5 -10 L3 0 L3.5 -10 L16.5 -10 L17 -20 L16.5 -10 L16 0',
      к:'M4 -20 L3 0 L3.5 -10 L19 -20 L3.5 -10 L18 0',
      т:'M2 -19 Q6 -20.2 11 -20 Q16 -20.2 20 -19 Q16 -20.2 11 -20 Q9 -6 8 0'}
    profile.personalForms=Object.fromEntries(Object.entries(paths).map(([ch,d])=>
      [ch,{w:engine.library[ch][1].w,strokes:[d]}]))
  }
  if(mode==='samplePersonal'){
    // Same bodies, no inter-letter anchors, like recorded glyphs returned by PocherkStrokes.compile.
    profile.personalForms=Object.fromEntries(Array.from('аеион',ch=>{
      const {w,strokes}=engine.library[ch][engine.baseForm(family,ch)]
      return [ch,{w,strokes}]
    }))
  }
  return profile
}

function routeWords(flow,lines,text,rect,face,original){
  const words=[]
  for(const [i,row] of [...flow.children].entries()){
    const chars=[...text.slice(lines[i].offsets[0],lines[i].offsets.at(-1))]
    let at=0,word
    for(const node of [...row.children]){
      let newWord=!word
      if(node.matches('.letter-hit')){
        while(at<chars.length&&/\s/u.test(chars[at])){at++;newWord=true}
        if(!/[\p{L}\p{N}]/u.test(chars[at]))newWord=true
        at++
      }else if(node.hasAttribute('data-line-hyphen'))newWord=true
      if(newWord){word=element('g');row.insertBefore(word,node);words.push(word)}
      word.append(node)
      if(node.matches('.letter-hit')&&!/[\p{L}\p{N}]/u.test(chars[at-1]))word=undefined
    }
  }
  const parts=words.map(word=>sheetJob(word,bed,rect,face,{x:200,y:30}).strokes)
  if(JSON.stringify(parts.flat())!==JSON.stringify(original))throw Error('Word grouping changed the production strokes')
  const ordered=[]
  function join(lines){
    const merged=[]
    for(const line of lines){
      const previous=merged.at(-1)
      if(previous&&dist(previous.at(-1),line[0])===0)previous.push(...line.slice(1))
      else merged.push([...line])
    }
    return merged
  }
  const depth=face==='lower'?6:7.7
  function cost(lines,start,next){
    let last=start,seconds=0
    for(const line of lines){
      const gap=dist(last,line[0])
      seconds+=gap*60/5000+(2*depth+(gap>=20?3:0))*60/1200
      last=line.at(-1)
    }
    const exit=dist(last,next)
    return seconds+exit*60/5000+(exit>=20?3*60/1200:0)
  }
  for(const [index,part] of parts.entries()){
    // Pin both ends: preview, word-to-word travel and page return remain identical.
    if(part.length<3){ordered.push(...join(part));continue}
    const first=part[0],end=part.at(-1),pending=part.slice(1,-1),candidate=[first]
    while(pending.length){
      const from=candidate.at(-1).at(-1)
      let best=0
      for(let j=1;j<pending.length;j++)if(dist(from,pending[j][0])<dist(from,pending[best][0]))best=j
      candidate.push(pending.splice(best,1)[0])
    }
    candidate.push(end)
    const before=join(part),after=join(candidate),start=ordered.at(-1)?.at(-1)??park,next=parts[index+1]?.[0][0]??park
    ordered.push(...(cost(after,start,next)<cost(before,start,next)?after:before))
  }
  return ordered
}

// Include one trip from and to park per page. The Go agent adds extra clearance
// for internal travels >=20 mm and for parking. All distances are in mm.
function measurePage(strokes){
  let last=park,ink=0,travel=0,high=0,points=0
  for(const [i,stroke] of strokes.entries()){
    const gap=dist(last,stroke[0])
    travel+=gap
    if(gap>=.001&&(i===0||gap>=20))high++
    for(let j=1;j<stroke.length;j++)ink+=dist(stroke[j-1],stroke[j])
    points+=stroke.length
    last=stroke.at(-1)
  }
  const home=dist(last,park)
  return {touches:strokes.length,points,ink,travel:travel+home,high:high+(home>=.001?1:0)}
}

export function runCase(doc,profile,mode='base',observePage){
  const pages=typeset(doc,profile,bed)
  if(pages.absent.length||pages.issues.length)throw Error('Unsupported case: '+[...pages.absent,...pages.issues].join(', '))
  const svg=element('svg'),host=element('g')
  svg.setAttribute('viewBox','0 0 210 300');svg.style.cssText='position:fixed;left:0;top:0;width:210px;height:300px;visibility:hidden'
  svg.append(host);document.body.append(svg)
  const result={pages:pages.count,touches:0,points:0,ink:0,travel:0,high:0,z:0}
  let firstStroke,firstPage
  try{
    for(let i=0;i<pages.count;i++){
      const paper=pages.paper(i),sheet=size(paper),place=paper.bedPlacement
      const rect=onBed({x:0,y:0,...sheet},sheet,place)
      host.setAttribute('transform',sheetTransform(sheet,place))
      const adjusted={...pages,flow:idx=>{
        const flow=pages.flow(idx,true)
        if(typeof mode==='function')mode(flow,pages.pageLines(idx),doc.text)
        else editMarks(flow,pages.pageLines(idx),doc.text,mode)
        return flow
      }}
      setPlotterInk(host,adjusted,i)
      const issue=placementProblem(inkBounds(host),sheet,place,bed,paper)
      if(issue)throw Error(issue)
      const job=sheetJob(host,bed,rect,paper.spread.side,{x:park[0],y:park[1]})
      if(mode==='wordRoute')job.strokes=routeWords(host.firstElementChild,pages.pageLines(i),doc.text,rect,paper.spread.side,job.strokes)
      observePage?.(job.strokes,paper)
      const m=measurePage(job.strokes)
      if(i===0){firstStroke=job.strokes[0][0];firstPage={...m}}
      for(const k of Object.keys(m))result[k]+=m[k]
      const depth=paper.firstPageSide==='left'?6:7.7
      result.z+=2*depth*m.touches+2*1.5*m.high
    }
  } finally {svg.remove()}
  const xySeconds=result.ink*60/5000,travelSeconds=result.travel*60/5000,zSeconds=result.z*60/1200
  return {...result,xySeconds,travelSeconds,zSeconds,seconds:xySeconds+travelSeconds+zSeconds,firstStroke,firstPage}
}

export function benchmark(){
  const rows=[]
  for(const [corpus,text] of Object.entries(texts)){
    for(const family of ['round','angular','print']){
      for(const seed of [17,73,211]){
        const variants=[...modes]
        if(family==='print')variants.push('singlePrint')
        if(family==='round')variants.push('samplePersonal')
        for(const mode of variants){
          const result=runCase({...notebook,text},handFor(family,seed,mode),mode)
          const {firstStroke,firstPage,...metrics}=result
          rows.push({corpus,chars:[...text].length,yo:[...text].filter(ch=>/[Ёё]/.test(ch)).length,family,seed,mode,...metrics})
        }
      }
    }
  }
  return rows
}

export function visualSamples(){
  return [['round','base'],['angular','base'],['print','base'],['print','singlePrint'],['print','simpleForms']].map(([family,mode])=>{
    let lines
    const metrics=runCase({...notebook,text:'окно такт всё йод'},handFor(family,17,mode),mode,(strokes,paper)=>{
      const {x,y}=paper.bedPlacement,w=size(paper).w
      lines=strokes.map(line=>line.map(([bedX,bedY])=>[y+w-bedY,bedX-x]))
    })
    return {family,mode,lines,touches:metrics.touches}
  })
}

export function sizeStudy(){
  const rows=[]
  for(const family of ['round','angular','print'])for(const seed of [17,73,211]){
    for(const percent of [55,75,100]){
      const doc={...notebook,handwritingPercent:percent,text:texts.letter}
      const {firstStroke,firstPage,...metrics}=runCase(doc,handFor(family,seed,'base'))
      rows.push({corpus:'letter',chars:[...doc.text].length,yo:1,family,seed,mode:'base',percent,...metrics})
    }
  }
  return rows
}
