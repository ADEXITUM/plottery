import '../handwriting/engine'

function surface(width:number,height:number) {
  const canvas=document.createElement('canvas')
  canvas.width=width; canvas.height=height
  return canvas
}
const gray=(value:number)=>'rgb('+Array(3).fill(Math.round(value)).join(',')+')'
export const pixels=(mm:number)=>Math.round(mm/25.4*300)

// One pressure curve per line, shared by letter strokes, returns and joins.
export function inkPressure(seed:number) {
  return (line:SVGGElement,first:number)=>{
    const random=window.PocherkVariation.random
    const width=Number(line.getAttribute('stroke-width'))||1.7
    const phase=random(seed,first,83)*Math.PI*2
    const count=line.children.length
    for(let i=0;i<count;i++){
      const run=i/7, k=Math.floor(run), t=run-k
      const wave=(1-t)*random(seed^first,k,84)+t*random(seed^first,k+1,84)
      const pressure=Math.min(1,Math.max(0,.16+.7*wave+.14*Math.sin(phase+i*.61)+
        .16*(random(seed^first,i,85)-.5)-.12*(i/Math.max(1,count))**3))
      const child=line.children[i]
      child.setAttribute('stroke-width',(width*(.74+.57*pressure)).toFixed(3))
      child.setAttribute('stroke-opacity',(.72+.28*pressure).toFixed(3))
    }
  }
}

function texture(ctx:CanvasRenderingContext2D,width:number,height:number,amount:number,random:(channel:number,index:number)=>number){
  // Coarse pulp clouds and fine, non-repeating fibres at fixed physical scales.
  for(const [scale,alpha,channel] of [[112,13,71],[19,9,72],[5,11,73]]){
    const field=surface(Math.ceil(width/scale),Math.ceil(height/scale))
    const paint=field.getContext('2d')!,noise=paint.createImageData(field.width,field.height)
    for(let i=0;i<noise.data.length;i+=4)noise.data[i+3]=Math.round(random(channel,i/4)**2*amount*alpha)
    paint.putImageData(noise,0,0)
    ctx.drawImage(field,0,0,width,height)
    field.width=0
  }
  ctx.save()
  ctx.lineWidth=.84;ctx.lineCap='round'
  const count=Math.round(width*height/245)
  for(let i=0;i<count;i++){
    if(i%512===0){
      ctx.beginPath()
      ctx.strokeStyle='rgba(0,0,0,'+amount*(.045+.08*random(78,i))+')'
    }
    const x=width*random(74,i),y=height*random(75,i)
    const angle=Math.PI*random(76,i),length=2+10*random(77,i)**2
    const dx=length*Math.cos(angle),dy=length*Math.sin(angle)
    ctx.moveTo(x,y);ctx.quadraticCurveTo(x+dx*.5-dy*.16,y+dy*.5+dx*.16,x+dx,y+dy)
    if(i%512===511||i===count-1)ctx.stroke()
  }
  ctx.restore()
}

export async function scanPage(blob:Blob,w:number,h:number,seed:number,strength:number) {
  const image=new Image(), url=URL.createObjectURL(blob)
  const width=pixels(w), height=pixels(h), amount=Math.max(0,Math.min(1,strength/100))
  const random=(channel:number,index=0)=>window.PocherkVariation.random(seed,index,channel)
  try {
    image.src=url; await image.decode()
    const sheet=surface(width,height), ctx=sheet.getContext('2d',{willReadFrequently:true})!
    if(!amount) { ctx.drawImage(image,0,0,width,height); return sheet }
    const left=random(1)<.5, depth=(.013+random(2)*.019)*amount
    const phase=random(3)*Math.PI*2, strip=Math.max(1,Math.round(width/900))
    for(let x=0;x<width;x+=strip) {
      const u=x/width, curl=Math.exp(-8*(left?u:1-u))
      const dy=height*(depth*curl+.004*amount*Math.sin(u*4+phase))
      const sw=Math.min(width-x,strip)
      ctx.drawImage(image,x,0,sw,height,x,dy,sw,height*(1-depth*1.6*curl))
    }
    ctx.globalCompositeOperation='source-atop'
    texture(ctx,width,height,amount,random)
    const shade=ctx.createLinearGradient(left?0:width,0,left?width:0,0)
    for(const [stop,alpha] of [[0,.65],[.022,.33],[.08,.11],[.31,.01],[.8,.035],[1,.12]]) {
      shade.addColorStop(stop,'rgba(0,0,0,'+alpha*amount+')')
    }
    ctx.fillStyle=shade; ctx.fillRect(0,0,width,height)
    // At 300 ppi a fleck occupies a few pixels. Intensity controls the
    // number of particles; individual centres stay dark even at low levels.
    const particles=Math.round(w*h*.0055*amount**1.4)
    for(let i=0;i<particles;i++) {
      let u=random(21,i)
      if(i%4===0) u=left?u*.05:1-u*.05
      const x=width*u
      const y=height*random(22,i), r=.65+2.6*random(23,i)**3
      ctx.fillStyle=gray(13+65*random(24,i))
      ctx.beginPath();ctx.moveTo(x-r,y+.3*r);ctx.lineTo(x-.35*r,y-r)
      ctx.lineTo(x+.8*r,y-.63*r);ctx.lineTo(x+r,y+.48*r);ctx.lineTo(x,y+.85*r);ctx.closePath();ctx.fill()
      if(i%17===0) ctx.fillRect(x+2.7*r,y-r,1,1)
    }
    // Dust on the scanner glass leaves streaks in the feed direction. A
    // shallow fold casts a paired highlight and shadow across the paper.
    for(let i=0;i<Math.floor(5*amount);i++) {
      const x=width*random(61,i), y=height*random(62,i)*.3
      ctx.fillStyle='rgba(0,0,0,'+(.025+.07*random(63,i))*amount+')'
      ctx.fillRect(x,y,.6+random(64,i)*1.7,height*(.2+.7*random(65,i)))
    }
    const foldY=height*(.23+.55*random(67)), foldDepth=height*.012
    const fold=ctx.createLinearGradient(0,foldY-foldDepth,0,foldY+foldDepth)
    for(const [offset,opacity] of [[0,0],[.43,.025],[.55,.11],[.68,0],[1,0]]) {
      fold.addColorStop(offset,'rgba(0,0,0,'+opacity*amount*amount+')')
    }
    ctx.save();ctx.transform(1,(random(68)-.5)*.045,0,1,0,0)
    ctx.fillStyle=fold;ctx.fillRect(0,foldY-foldDepth,width,2*foldDepth);ctx.restore()
    const tile=surface(157,169), grain=tile.getContext('2d')!
    const grains=grain.createImageData(tile.width,tile.height)
    for(let i=0;i<grains.data.length;i+=4) grains.data[i+3]=Math.floor(random(59,i/4)*13*amount)
    grain.putImageData(grains,0,0); ctx.fillStyle=ctx.createPattern(tile,'repeat')!;ctx.fillRect(0,0,width,height)
    const result=surface(width,height), bed=result.getContext('2d',{alpha:false,willReadFrequently:true})!
    bed.fillStyle=gray(50+random(8)*140); bed.fillRect(0,0,width,height)
    bed.translate(width*(.5+(random(9)-.5)*.032*amount),height*(.5+(random(10)-.5)*.021*amount))
    bed.rotate((random(11)<.5?-1:1)*(.9+random(12)*2.5)*amount*Math.PI/180)
    bed.drawImage(sheet,-width/2,-height/2)
    sheet.width=0
    return result
  } finally { URL.revokeObjectURL(url) }
}
