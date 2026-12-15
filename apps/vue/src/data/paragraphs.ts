import type {InkMark,LetterDocument} from './model'

export function paragraphs(text:string) {
  let end=0
  return text.normalize('NFC').replace(/\r\n?/g,'\n').split('\n').flatMap(line=>{
    end+=Array.from(line).length+1
    return line.trim()?[{content:line,label:line.trim().slice(0,32),end:end-1}]:[]
  })
}
export function toggleMark(marks:InkMark[],selection:InkMark){
  const {start,end,kind}=selection
  const clear=marks.some(m=>m.kind===kind&&m.start<=start&&m.end>=end)
  const result:InkMark[]=[]
  for(const m of marks){
    if(m.kind!==kind||m.end<=start||m.start>=end){result.push(m);continue}
    if(m.start<start)result.push({...m,end:start})
    if(m.end>end)result.push({...m,start:end})
  }
  if(!clear)result.push(selection)
  const merged:InkMark[]=[]
  for(const m of result.sort((a,b)=>a.kind.localeCompare(b.kind)||a.start-b.start)){
    const tail=merged.at(-1)
    if(tail&&tail.kind===m.kind&&tail.end===m.start)merged[merged.length-1]={...tail,end:m.end}
    else merged.push(m)
  }
  return merged
}

export function editText(doc:LetterDocument,text:string,afterFigures=false) {
  if(doc.marks?.length){
    const old=doc.text,diff=text.length-old.length
    let left=0,right=old.length
    while(left<Math.min(old.length,text.length)&&old[left]===text[left])left++
    while(right>left&&right+diff>left&&old[right-1]===text[right+diff-1])right--
    doc.marks=doc.marks.map(m=>{
      if(m.end<=left)return m
      if(m.start>=right)return {...m,start:m.start+diff,end:m.end+diff}
      return {...m,start:Math.min(left,m.start),end:m.end>=right?m.end+diff:left}
    }).filter(m=>m.start<m.end)
  }
  // A caption follows the current figures. Pin end-of-text figures to the
  // previous paragraph before the caption becomes the new last paragraph.
  if(afterFigures){
    const last=paragraphs(doc.text).length
    for(const block of doc.blocks){
      if((!block.mode||block.mode==='flow')&&(block.after===null||block.after>last))block.after=last
    }
  }
  if(doc.alignments?.length||doc.paragraphStyles?.length) {
    const before=doc.text.split('\n'),after=text.split('\n'),styles=doc.alignments
    let start=0,tail=0
    while(start<Math.min(before.length,after.length)&&before[start]===after[start]) start++
    while(tail<Math.min(before.length,after.length)-start&&before[before.length-1-tail]===after[after.length-1-tail]) tail++
    const formats=doc.paragraphStyles
    if(formats)doc.paragraphStyles=after.map((_,i)=>{
      if(i<start)return formats[i]??{}
      if(i>=after.length-tail)return formats[before.length-after.length+i]??{}
      if(i>=before.length-tail)return {indent:formats[start]?.indent}
      return formats[i]??{}
    })
    if(styles)doc.alignments=after.map((_,i)=>{
      if(i<start) return styles[i]??'left'
      if(i>=after.length-tail) return styles[before.length-after.length+i]??'left'
      return styles[Math.max(0,Math.min(i,before.length-tail-1))]??'left'
    })
  }
  if(doc.blocks.some(b=>b.after!==null && b.after>0)) {
    const old=paragraphs(doc.text),next=paragraphs(text)
    let first=0,tail=0
    while(first<Math.min(old.length,next.length) && old[first].content===next[first].content) first++
    while(tail<Math.min(old.length,next.length)-first && old[old.length-1-tail].content===next[next.length-1-tail].content) tail++
    for(const block of doc.blocks) {
      if(block.after===null || block.after<=first) continue
      if(block.after>old.length) {block.after=null;continue}
      if(block.after>old.length-tail) block.after+=next.length-old.length
      else if(block.after===old.length-tail) block.after=next.length-tail
      else block.after=Math.min(block.after,next.length-tail)
    }
  }
  doc.text=text
}
