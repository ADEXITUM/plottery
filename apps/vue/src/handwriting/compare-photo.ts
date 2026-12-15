import {engine} from './engine'
import type {Hand} from '../data/model'

export async function comparisonSheet(rows:HTMLCanvasElement[],hands:Hand[]){
  const sheet=document.createElement('canvas')
  sheet.width=960;sheet.height=768
  const ctx=sheet.getContext('2d')!
  ctx.fillStyle='white';ctx.fillRect(0,0,960,768)
  ctx.fillStyle='#18314c';ctx.font='bold 24px sans-serif'
  ctx.fillText('Образец',18,30)
  function draw(image:HTMLCanvasElement|HTMLImageElement,y:number,height:number,left:number){
    const scale=Math.min((944-left)/image.width,height/image.height)
    ctx.drawImage(image,left,y+(height-image.height*scale)/2,image.width*scale,image.height*scale)
  }
  rows.forEach((row,i)=>draw(row,38+300*i/rows.length,300/rows.length-3,16))
  for(const [index,hand] of hands.entries()){
    const {page}=engine.render('Мама мыла раму. День и вечер. Весна в городе.',hand)
    const box=page.viewBox.baseVal
    page.setAttribute('width',String(Math.ceil(box.width*2)))
    page.setAttribute('height',String(Math.ceil(box.height*2)))
    const image=new Image()
    image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(page.outerHTML)
    await image.decode()
    const y=340+index*142
    ctx.fillStyle='#cbd3df';ctx.fillRect(0,y,960,2)
    ctx.fillStyle='#18314c';ctx.fillText(String(index+1),18,y+75)
    draw(image,y+4,134,56)
  }
  const png=sheet.toDataURL()
  if(png.length>1100000)throw Error('Выберите меньше строк или обрежьте фон.')
  return png
}

export async function comparePhoto(image:string,hands:Hand[],signal:AbortSignal){
  const response=await fetch('./api/lecture',{method:'POST',redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({task:'hand-comparison',image}),signal})
  if(!response.ok)throw Error(response.status===429?'Сервер занят или исчерпан лимит. Повторите позже.':'Не удалось сравнить образцы. Локальные варианты доступны.')
  const {fit,cost}=await response.json()
  const base=hands[fit?.candidate-1]
  if(!base||!['balanced','flat','wave','arch'].includes(fit.connection)||
    ![fit.slant,fit.spacing,fit.width,fit.joins].every(Number.isInteger))throw Error('Не удалось проверить настройки модели.')
  const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(n,max))
  const hand:Hand={...base,connection:fit.connection,slant:clamp(base.slant+fit.slant,-32,30),
    width:clamp((base.width??100)+fit.width,45,120),spacing:clamp(base.spacing+fit.spacing,0,60),
    joins:clamp(base.joins+fit.joins,0,100)}
  return {hand,candidate:fit.candidate as number,cost:typeof cost==='number'?cost:undefined}
}
