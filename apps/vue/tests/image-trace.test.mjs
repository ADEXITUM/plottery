import test from 'node:test'
import assert from 'node:assert/strict'
import {traceImage,initialThreshold} from '../src/editor/image/trace.ts'
import {cropBetween,preparePhoto,silhouette} from '../src/editor/image/photo.ts'
import {tracePhoto} from '../src/editor/image/process.ts'
import {suggestTraces} from '../src/editor/image/suggest.ts'
import {validRecipe} from '../src/data/image-recipe.ts'
import {imageScale} from '../src/rendering/figure-size.ts'
import {traceLabels,crossesBox} from '../src/editor/image/labels.ts'
import {estimateSeconds,approximate,duration,motionTime} from '../src/plotter/timing.ts'
import {routeImageStrokes,joinNearby,groupStrokes} from '../src/rendering/image-strokes.ts'

function image(width,height,ink) {
  const gray=Uint8Array.from({length:width*height},(_,i)=>ink(i%width,Math.floor(i/width))?30:245)
  return {width,height,gray}
}
const trace=(input,clean=true)=>traceImage(input,{threshold:initialThreshold(input.gray),clean}).drawing

const source=image=>({image,space:{maxW:160,maxH:220},region:{kind:'all'},labels:[],excluded:[],labelLevel:0,speed:'fast'})
const recommended=input=>suggestTraces(input).find(c=>c.recommended)

test('the suggested diagram uses the available paper width and the chosen speed',()=>{
  const input=source(image(700,80,(x,y)=>x>5&&x<695&&y===35))
  const choices=suggestTraces(input)
  assert.equal(choices.length,4)
  const {preset,preview:{drawing},seconds}=choices.find(c=>c.recommended)
  assert.equal(preset,'ink')
  assert.equal(imageScale(drawing,input.space)*drawing.width,156)
  assert.equal(seconds,estimateSeconds(drawing.strokes,'fast',156/drawing.width))
  assert.ok(recommended({...input,speed:'standard'}).seconds>seconds)
  assert.ok(recommended({...input,space:{...input.space,width:70}}).seconds<seconds)
  assert.ok(choices.every(c=>c.preset==='groups'||c.preview.bridges.length===0))
})

test('small components favour keeping dots over a faster trace until cropped or excluded',()=>{
  const input=source(image(100,70,(x,y)=>y===50||([10,20,30,40].includes(x)&&(y===7||y>=11&&y<=20))))
  const best=recommended(input),diagram=suggestTraces(input).find(c=>c.preset==='ink')
  assert.equal(best.preset,'labels')
  assert.equal(best.preview.drawing.strokes.length,9)
  assert.ok(best.seconds>diagram.seconds)
  const rect={x:0,y:0,width:100,height:30}
  assert.equal(recommended({...input,excluded:[rect]}).preset,'ink')
  assert.equal(recommended({...input,region:{kind:'crop',rect:{...rect,y:32}}}).preset,'ink')
  const labels=[{...rect,image:image(100,30,(x,y)=>x===20&&y<=10)}]
  for(const {preview} of suggestTraces({...input,labels})){
    assert.ok(preview.drawing.strokes.some(line=>line.every(([x,y])=>x+preview.offset[0]===20&&y+preview.offset[1]<=10)))
  }
})

test('tonal backgrounds favour photo edges, one failed pass does not erase others',()=>{
  const dark=image(200,50,(_,y)=>y!==15)
  const lightLine=recommended(source(dark))
  assert.equal(lightLine.invert,true)
  assert.equal(lightLine.preview.drawing.strokes.length,1)
  assert.equal(dark.gray[0],30)
  const photo=image(120,60,()=>false)
  photo.gray=photo.gray.map((_,i)=>Math.round(55+i%120+(i%120>80?60:0)))
  assert.equal(recommended(source(photo)).preset,'edges')
  const dots=suggestTraces(source(image(50,40,(x,y)=>x===22&&y===20)))
  assert.equal(dots[0].preset,'labels')
  assert.throws(()=>suggestTraces(source(image(40,50,()=>false))),/Штрихов не видно/)
})

test('a wide horizontal mark reaching the edge gives one centre line',()=>{
  const drawing=trace(image(50,20,(x,y)=>x<=45&&y>=7&&y<=11))
  assert.equal(drawing.strokes.length,1)
  assert.equal(drawing.strokes[0].length,2)
  assert.equal(drawing.height,2)
  assert.ok(drawing.width>39)
})

test('time order includes 40% dense groups and uses the same lines as the manual route',()=>{
  const input=source(image(250,110,(x,y)=>x>10&&x<180&&y%7===0))
  for(const speed of ['fast','standard']){
    const list=suggestTraces({...input,speed})
    assert.deepEqual(list.map(c=>c.seconds),list.map(c=>c.seconds).sort((a,b)=>a-b))
    const grouped=list.find(c=>c.preset==='groups')
    assert.equal(grouped.threshold,145)
    assert.ok(grouped.preview.bridges.length)
    assert.deepEqual(grouped.preview,tracePhoto({...input,mode:'edges',strategy:'groups',gap:0,fast:true,
      invert:false,options:{threshold:145,simplifyDense:true,clean:true,smooth:true}}))
  }
})

test('protected solid dots survive cleaning, grouping and clipping, exclusions still win',()=>{
  const dot={x:20,y:10,width:2,height:2}
  const input=source(image(90,40,(x,y)=>x>=20&&x<22&&y>=10&&y<12||y===15||y===18))
  const request={...input,region:{kind:'crop',rect:{x:10,y:5,width:68,height:30}},
    mode:'ink',strategy:'groups',gap:0,fast:true,invert:false,options:{threshold:140,clean:true,simplifyDense:true},
    labels:[{...dot,image:image(6,6,()=>true)}]}
  const hasDot=r=>r.drawing.strokes.some(l=>l.some(([x,y])=>x+r.offset[0]===20&&y+r.offset[1]===10))
  assert.ok(hasDot(tracePhoto(request)))
  assert.ok(!hasDot(tracePhoto({...request,excluded:[dot]})))
  assert.throws(()=>traceImage(input.image,{threshold:140,clean:true,simplifyDense:true,
    labelLines:Array.from({length:1201},()=>[[0,0],[1,1]])}),/рамках подписей/)
})

test('saved selections require compatible dimensions, valid IDs and in-bounds coordinates',()=>{
  const f={id:1,x:10,y:14,width:12,height:10,kind:'label'}
  const r={version:1,width:40,height:40,tool:'all',mode:'edges',preset:'groups',strategy:'groups',
    selection:{points:[],closed:false,frames:[f]},threshold:145,details:40,gap:0,labelLevel:0,
    clean:true,shade:false,invert:false,fast:true,detail:false,smooth:true}
  assert.ok(validRecipe(r,40,40))
  assert.ok(!validRecipe(r,39,40))
  for(const change of [{version:2},{details:-1},{tool:'crop'},{preset:'fake'},
    {selection:{...r.selection,frames:[f,f]}},{selection:{...r.selection,frames:[{...f,x:35}]}}])
    assert.ok(!validRecipe({...r,...change},40,40))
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

test('crop and inversion isolate a bright mark on dark paper',()=>{
  const source=image(72,48,(x,y)=>y!==22||x<6||x>63)
  const rect=cropBetween([38,35],[3,12])
  const prepared=preparePhoto(source,{kind:'crop',rect},'ink',true)
  assert.deepEqual([prepared.width,prepared.height],[35,23])
  const lines=trace(prepared).strokes
  assert.equal(lines.length,1)
  assert.equal(lines[0][0][1],lines[0][1][1])
})

test('photo edges keep the selected subject and leave surrounding detail white',()=>{
  const width=80,height=60
  const gray=Uint8Array.from({length:width*height},(_,i)=>{
    const x=i%width,y=Math.floor(i/width)
    return x<14?(x%2?35:180):x>=28&&x<53&&y>=16&&y<44?82:151
  })
  const points=[[21,10],[59,10],[59,51],[21,51]]
  const processed=preparePhoto({width,height,gray},{kind:'outline',points},'edges')
  assert.ok(processed.gray.some(v=>v<160))
  for(let y=0;y<height;y++)assert.ok(processed.gray.subarray(y*width,y*width+21).every(v=>v===255))
  const result=traceImage(processed,{threshold:160,clean:true})
  assert.ok(result.drawing.width>=23&&result.drawing.width<=29)
  assert.ok(result.drawing.height>=26&&result.drawing.height<=32)
})

test('a hand-marked silhouette becomes one closed stroke in its own bounds',()=>{
  const points=[[11,18],[30,9],[44,24],[34,45],[12,40]]
  const result=silhouette(points)
  assert.deepEqual(result.offset,[10,8])
  assert.deepEqual([result.drawing.width,result.drawing.height],[35,38])
  assert.equal(result.drawing.strokes.length,1)
  assert.deepEqual(result.drawing.strokes[0].at(-1),result.drawing.strokes[0][0])
  assert.throws(()=>silhouette([[2,2],[4,4],[7,7]]),/Замкните контур/)
})

test('an over-budget engraving keeps its long outline and reports the discarded marks',()=>{
  const input=image(130,130,(x,y)=>y===128||(x%3===0&&y%3===0))
  const result=traceImage(input,{threshold:150,clean:false,simplifyDense:true})
  assert.ok(result.omitted>100)
  assert.ok(result.drawing.strokes.length<=1200)
  assert.ok(result.drawing.strokes.some(line=>Math.abs(line[0][0]-line.at(-1)[0])>100))
})

test('image routing joins exact endpoints, preserves edges and visits nearby trails first',()=>{
  const original=[
    [[80,8],[81,8]],[[10,8],[12,8]],[[0,1],[2,1]],
    [[2,1],[4,2]],[[2,1],[2,4]],[[12,8],[13,8]],
  ]
  const route=routeImageStrokes(original)
  const edges=lines=>lines.flatMap(line=>line.slice(1).map((p,i)=>[p.join(','),line[i].join(',')].sort().join(' / '))).sort()
  assert.deepEqual(edges(route),edges(original))
  assert.equal(route.length,4)
  assert.ok(route[0][0][0]<10)
  assert.deepEqual(route.at(-1),original[0])
})

test('optional gap connectors respect labels, distance and the maximum new stroke length',()=>{
  const routes=[[[0,0],[2,2]],[[4,2],[6,2]],[[8,2],[9,2]],[[22,2],[25,2]]]
  const original=structuredClone(routes)
  assert.equal(joinNearby(routes,0).length,4)
  assert.equal(joinNearby(routes,2).length,2)
  assert.equal(joinNearby(routes,2,line=>line===routes[1]).length,4)
  assert.deepEqual(joinNearby(routes,2).flat(),original.flat())
  assert.deepEqual(routes,original)
  assert.equal(joinNearby([[[0,0],[900,0]],[[899,1],[0,1]]],3).length,2)
})
test('a label retains its dot even under speck removal',()=>{
  const src=image(32,14,(x,y)=>y===6&&(x===1||x>=9))
  const preserve=new Uint8Array(src.gray.length)
  preserve[6*src.width+1]=1
  const opts={threshold:100,clean:true,simplifyDense:true,smooth:true}
  assert.equal(traceImage(src,opts).drawing.strokes.length,1)
  assert.equal(traceImage(src,{...opts,preserve}).drawing.strokes.length,2)
})

test('group routing can reverse strokes, preserves remote objects, and skips boxed labels',()=>{
  const lines=[[[0,0],[20,0]],[[20,2],[0,2]],[[0,4],[20,4]],[[210,0],[220,0]],[[0,5],[2,5]]]
  const original=structuredClone(lines),bridges=[]
  const result=groupStrokes(lines,line=>line===lines[4],()=>false,bridges)
  assert.equal(result.length,3)
  assert.equal(bridges.length,2)
  assert.deepEqual(result.flat().map(String).sort(),original.flat().map(String).sort())
  assert.deepEqual(lines,original)
  assert.ok(result.some(l=>l.length===6))
  assert.ok(result.some(l=>l.length===2&&l[0][0]>=210))
})
test('a single trail covers every input line unless a connector crosses a label',()=>{
  const lines=[[[0,0],[2,0]],[[7,0],[8,0]],[[100,0],[105,0]]]
  const blocked=(a,b)=>crossesBox(a,b,{x:50,y:-4,width:8,height:8})
  assert.equal(joinNearby(lines,Infinity,()=>false,()=>false,Infinity).length,1)
  assert.equal(joinNearby(lines,Infinity,()=>false,blocked,Infinity).length,2)
  assert.ok(!blocked([0,10],[70,10]))
  assert.ok(blocked([55,10],[55,-10]))
})
test('a higher resolution crop restores a missing letter bar and dot in original coordinates',()=>{
  const base=image(20,20,()=>false)
  const hi=image(18,18,(x,y)=>y===9&&x>1&&x<16||x===12&&y===4)
  const region={x:2,y:5,width:6,height:6,image:hi}
  const labels=traceLabels(base,[region,structuredClone(region)],false,0)
  const {drawing,offset}=traceImage(base,{threshold:150,clean:true,smooth:true,simplifyDense:true,...labels})
  assert.equal(drawing.strokes.length,2)
  for(const [x,y] of drawing.strokes.flat()){
    assert.ok(x+offset[0]>=2&&x+offset[0]<8)
    assert.ok(y+offset[1]>=5&&y+offset[1]<11)
  }
})
test('letter samples keep internal travel, exclude parking and scale linearly with clearance',()=>{
  const strokes=[[[10,20],[13,24]],[],[[16,28],[19,32]]]
  const sample=motionTime(strokes,'fast',1,3,null)
  assert.equal(sample.lifts,2)
  assert.ok(Math.abs(sample.seconds-1.12*60*(15/5000+12/1200))<1e-9)
  assert.ok(Math.abs(sample.travelSeconds-1.12*60*5/5000)<1e-9)
  const full=motionTime(strokes,'fast',1,3,[0,0])
  assert.ok(full.travelSeconds>sample.travelSeconds)
  assert.ok(Math.abs(motionTime(strokes,'fast',1,5,null).seconds-sample.seconds-sample.verticalSeconds*2/3)<1e-9)
})
test('short and long transfers both cost one full measured gap up and down per stroke',()=>{
  for(const x of [2,40]){
    const lines=[[[0,0],[1,0]],[],[[x,0],[x+1,0]]]
    const {verticalSeconds,lifts}=motionTime(lines,'standard',1,2)
    assert.equal(lifts,2)
    assert.ok(Math.abs(verticalSeconds-2*2*2/10*1.12)<1e-9)
    assert.equal(motionTime(lines,'fast',1,2).verticalSeconds,verticalSeconds/2)
  }
})
test('estimated print time charges for each lift, length, speed, and long travel',()=>{
  const two=[[[0,0],[1,0]],[[2,0],[3,0]]]
  const fast=estimateSeconds(two,'fast')
  assert.ok(estimateSeconds(two,'standard')>fast)
  assert.ok(estimateSeconds(two,'fast',20)>fast)
  assert.ok(estimateSeconds(two,'fast',1,8)>fast)
  assert.ok(estimateSeconds([two.flat()],'fast')<fast)
  assert.equal(estimateSeconds([],'fast'),0)
  assert.equal(duration(214),'3 мин 34 с')
  assert.equal(approximate(214),'≈ 3 мин 30 с')
})

test('protected strokes keep their source coordinates inside a crop or outline and respect erasure',()=>{
  const label={x:4,y:4,width:28,height:24,image:image(84,72,(x,y)=>y===25&&x<76)}
  const rect={x:12,y:8,width:64,height:34}
  const outline={kind:'outline',points:[[12,8],[76,8],[76,42],[12,42]]}
  for(const region of [{kind:'crop',rect},outline])for(const mode of ['ink','edges']){
    const result=tracePhoto({
      image:image(80,50,(x,y)=>y===32&&x>35),options:{threshold:150,clean:true,smooth:true},
      mode,region,labels:[label],excluded:[{x:19,y:8,width:4,height:30}],
      invert:false,fast:true,gap:16,labelLevel:0,strategy:'single',
    })
    const [dx,dy]=result.offset
    const text=result.drawing.strokes.filter(line=>line[0][1]+dy<18)
    assert.equal(text.length,2)
    for(const line of text){
      assert.ok(line.every(([x,y])=>x+dx>=11.5&&x+dx<30&&Math.abs(y+dy-12)<.5))
      assert.ok(line.every(([x])=>x+dx<19)||line.every(([x])=>x+dx>=22.5))
    }
  }
})

test('no route reconnects ink through an excluded strip or a concave boundary',()=>{
  const notch={kind:'outline',points:[[0,0],[30,0],[30,34],[48,34],[48,0],[79,0],[79,49],[0,49]]}
  for(const strategy of ['nearby','groups','single'])for(const region of [notch,{kind:'all'}]){
    const result=tracePhoto({
      image:image(80,50,(x,y)=>y===15||y===20),options:{threshold:150,clean:true,smooth:true},
      mode:'ink',region,labels:[],excluded:region===notch?[]:[{x:30,y:0,width:18,height:50}],
      invert:false,fast:false,gap:30,labelLevel:0,strategy,
    })
    const dx=result.offset[0]
    assert.ok(result.drawing.strokes.length>=2)
    for(const line of result.drawing.strokes){
      assert.ok(line.every(([x])=>x+dx<30)||line.every(([x])=>x+dx>=48))
    }
  }
})
