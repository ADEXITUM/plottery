import test from 'node:test'
import assert from 'node:assert/strict'
import {traceImage,initialThreshold} from '../src/editor/image/trace.ts'

function image(width,height,ink) {
  const gray=Uint8Array.from({length:width*height},(_,i)=>ink(i%width,Math.floor(i/width))?30:245)
  return {width,height,gray}
}
const trace=(input,clean=true)=>traceImage(input,{threshold:initialThreshold(input.gray),clean}).drawing

test('a wide horizontal mark reaching the edge gives one centre line',()=>{
  const drawing=trace(image(50,20,(x,y)=>x<=45&&y>=7&&y<=11))
  assert.equal(drawing.strokes.length,1)
  assert.equal(drawing.strokes[0].length,2)
  assert.equal(drawing.height,2)
  assert.ok(drawing.width>39)
})
test('a ring stays closed and a junction keeps its three branches',()=>{
  const ring=trace(image(41,41,(x,y)=>Math.abs(Math.hypot(x-20,y-20)-13)<2))
  assert.equal(ring.strokes.length,1)
  const loop=ring.strokes[0]
  assert.deepEqual(loop.at(-1),loop[0])
  assert.ok(loop.length>6)
  const tee=trace(image(31,31,(x,y)=>(y===7&&x>=4&&x<=26)||(x===15&&y>=7&&y<=24)))
  assert.equal(tee.strokes.length,3)
  assert.deepEqual(tee.strokes.map(s=>s.length),[2,2,2])
})
test('a diagonal survives, with an isolated dot retained only when requested',()=>{
  const input=image(30,30,(x,y)=>x===y||(x===2&&y===24))
  assert.equal(trace(input).strokes.length,1)
  assert.equal(trace(input,false).strokes.length,2)
  assert.equal(trace(image(8,8,(x,y)=>x>=2&&x<=3&&y>=3&&y<=4),false).strokes.length,1)
  assert.deepEqual(trace(input),trace(input))
})
test('threshold can reveal faint ink and reports blank, dark or excessive input',()=>{
  const faint=image(30,30,(x,y)=>x===y)
  faint.gray=faint.gray.map(v=>v===30?211:255)
  assert.throws(()=>traceImage(faint,{threshold:160,clean:true}),/Штрихов не видно/)
  assert.equal(trace(faint).strokes.length,1)
  assert.throws(()=>trace(image(30,30,()=>true)),/весь фон/)
  assert.throws(()=>trace(image(30,30,()=>false)),/не видно/)
  assert.throws(()=>trace(image(130,130,(x,y)=>x%3===0&&y%3===0),false),/много мелких/)
})

test('shadow strokes follow tone density, lift at white gaps and reproduce deterministically',()=>{
  const width=138,height=46,levels=[213,169,58]
  const gray=Uint8Array.from({length:width*height},(_,i)=>{
    const x=i%width,y=Math.floor(i/width)
    return y>=6&&y<40&&x%46>=6&&x%46<40?levels[Math.floor(x/46)]:255
  })
  const source={width,height,gray},options={threshold:100,clean:true,shade:true}
  const trace=traceImage(source,options)
  assert.deepEqual(trace,traceImage(source,options))
  assert.equal(traceImage(source,{...options,shade:false}).hatchCount,0)
  assert.ok(trace.hatchCount>0)
  const lengths=[0,0,0],crossings=[0,0,0]
  for(const [a,b] of trace.drawing.strokes.slice(-trace.hatchCount)) {
    const [x,y]=trace.offset,zone=Math.floor((x+(a[0]+b[0])/2)/46)
    for(let t=0;t<=1;t+=.1) {
      const px=Math.round(x+a[0]+(b[0]-a[0])*t),py=Math.round(y+a[1]+(b[1]-a[1])*t)
      // Endpoints can lie half a sample beyond the last dark pixel.
      if(t>.05&&t<.95) assert.equal(gray[py*width+px],levels[zone])
    }
    lengths[zone]+=Math.hypot(b[0]-a[0],b[1]-a[1])
    if((b[0]-a[0])*(b[1]-a[1])>0) crossings[zone]++
  }
  assert.ok(lengths[0]>0&&lengths[1]>lengths[0]&&lengths[2]>lengths[1])
  assert.ok(!crossings[0]&&!crossings[1]&&crossings[2]>0)
})
test('a narrow outline gets no transverse hatching and a pale shadow can stand alone',()=>{
  const outline=image(80,40,(x,y)=>x>=5&&x<=70&&y===20)
  const options={threshold:100,clean:true,shade:true}
  assert.equal(traceImage(outline,options).hatchCount,0)
  const patch=image(80,40,(x,y)=>x>20&&x<60&&y>10&&y<30)
  patch.gray=patch.gray.map(v=>v===30?185:255)
  const result=traceImage(patch,{...options,threshold:10})
  assert.ok(result.hatchCount>0)
  assert.equal(result.drawing.strokes.length,result.hatchCount)
})
