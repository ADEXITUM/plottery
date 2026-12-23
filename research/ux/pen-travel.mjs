// Offline only. Nominal motion time, excluding acceleration, pauses, host and controller latency.
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'

const distance=([x,y],[u,v])=>Math.hypot(x-u,y-v)
const inputs=process.argv.slice(2)
if(!inputs.length)for(const name of ['text','rows','lighthouse','rosette']){
  for(const face of ['lower','upper'])inputs.push(fileURLToPath(new URL(
    '../../tests/plotter/jobs/'+name+'-'+face+'.plottery.json',import.meta.url)))
}
const rows=inputs.map(file=>{
  const {strokes,face}=JSON.parse(readFileSync(file,'utf8'))
  const park=[200,30] // compare web studio routes with the same starting point
  let last=park,ink=0,travel=0,short=0,small=0,segments=0
  for(const [i,line] of strokes.entries()){
    const gap=distance(last,line[0])
    if(i&&gap<20)short++
    travel+=gap
    for(let j=1;j<line.length;j++){
      const mm=distance(line[j-1],line[j])
      ink+=mm
      if(mm<.15)small++
      segments++
    }
    last=line.at(-1)
  }
  travel+=distance(last,park)
  const n=strokes.length
  const seconds=(gap,fast=false)=>Math.round(60*(ink/(fast?5000:1800)+travel/(fast?5000:3000)+2*n*gap/(fast?1200:600)))
  return {job:file.split(/[\\/]/).at(-1).split('.')[0],face,strokes:n,short,segments,under015:small,
    inkMM:Math.round(ink),travelMM:Math.round(travel),gap2s:seconds(2),gap6s:seconds(6),
    fastGap2s:seconds(2,true),extraZ1mmSec:+(short*2*60/600).toFixed(1)}
})
console.table(rows)
