// Local IMG-1 comparison. The control PNG stays outside the repository.
import {chromium} from 'playwright-core'
import {readFile} from 'node:fs/promises'
import {suggestTraces} from '../src/editor/image/suggest.ts'
import {tracePhoto} from '../src/editor/image/process.ts'
import {imageScale} from '../src/rendering/figure-size.ts'
import {estimateSeconds,duration} from '../src/plotter/timing.ts'
import {initialThreshold} from '../src/editor/image/trace.ts'

const png=await readFile(process.argv[2])
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL??'chrome'})
try{
  const page=await browser.newPage()
  const pixels=await page.evaluate(async data=>{
    const img=new Image()
    img.src='data:image/png;base64,'+data
    await img.decode()
    if(img.width!==780||img.height!==806)throw Error('Ожидается контрольный рисунок 780 × 806.')
    const ctx=new OffscreenCanvas(img.width,img.height).getContext('2d')
    ctx.fillStyle='white';ctx.fillRect(0,0,img.width,img.height);ctx.drawImage(img,0,0)
    const rgba=ctx.getImageData(0,0,img.width,img.height).data
    let gray=''
    for(let i=0;i<rgba.length;i+=4)gray+=String.fromCharCode(Math.round(.2126*rgba[i]+.7152*rgba[i+1]+.0722*rgba[i+2]))
    return btoa(gray)
  },png.toString('base64'))
  const image={width:780,height:806,gray:new Uint8Array(Buffer.from(pixels,'base64'))}
  const source={image,space:{maxW:182,maxH:270,width:157},region:{kind:'all'},labels:[],excluded:[],labelLevel:0,speed:'fast'}
  const results=suggestTraces(source)
  const initial=suggestTraces({...source,space:{...source.space,width:undefined}})
  const threshold=initialThreshold(image.gray)
  for(const gap of [8,16]){
    const preview=tracePhoto({...source,mode:'ink',invert:false,fast:false,strategy:'nearby',gap,
      options:{threshold,clean:true,smooth:true,simplifyDense:true}})
    results.push({preset:String(gap),preview,threshold})
  }
  const rows=[]
  for(const {preset,preview,threshold} of results){
    const {drawing,bridges,offset:[x,y]}=preview
    const scale=imageScale(drawing,source.space)
    // Count connectors crossing at least 0.5 mm of continuous near-white background.
    const suspect=bridges.filter(([[a,b],[c,d]])=>{
      const length=Math.hypot(c-a,d-b),steps=Math.ceil(2*length)
      let white=0
      for(let i=0;i<steps;i++){
        const t=(i+.5)/steps
        const idx=Math.round(y+b+t*(d-b))*image.width+Math.round(x+a+t*(c-a))
        white=image.gray[idx]>=235?white+length*scale/steps:0
        if(white>=.5)return true
      }
      return false
    })
    const auto=initial.find(item=>item.preset===preset)
    rows.push({preset,threshold,strokes:drawing.strokes.length,bridges:bridges.length,suspect:suspect.length,
      initial:duration(auto?.seconds??estimateSeconds(drawing.strokes,source.speed,imageScale(drawing,{...source.space,width:undefined}))),
      time:duration(estimateSeconds(drawing.strokes,source.speed,scale))})
    if(process.argv[3]){
      const path=lines=>lines.map(line=>'M'+line.join('L')).join('')
      await page.setContent('<svg width="1170" height="1209" viewBox="0 0 780 806" fill="none" stroke="black" stroke-width="'+.32/scale+'" stroke-linecap="round" stroke-linejoin="round">'+
        '<g transform="translate('+x+' '+y+')"><path d="'+path(drawing.strokes)+'"/><path stroke="orange" d="'+path(bridges)+'"/><path stroke="red" d="'+path(suspect)+'"/></g></svg>')
      await page.locator('svg').screenshot({path:process.argv[3]+'/'+preset+'.png'})
    }
  }
  console.table(rows)
}finally{await browser.close()}
