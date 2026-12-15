const $=id=>document.getElementById(id)
const canvas=document.querySelector("canvas"), ctx=canvas.getContext('2d')
const pen=window.PocherkPen
let photo,selection,drag,fit,request=0,loadId=0,seed=17,trial=17
const message=(id,value)=>{$(id).textContent=value}
async function post(path,body){
  const response=await fetch(path,{method:'POST',body})
  const data=await response.json()
  if(!response.ok)throw Error(data.error)
  return data
}
function draw(){
  ctx.fillStyle='white'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.drawImage(photo,0,0)
  if(!selection)return
  const [x,y,w,h]=selection
  ctx.beginPath()
  ctx.rect(0,0,canvas.width,canvas.height)
  ctx.rect(x,y,w,h)
  ctx.fillStyle='#19274888'
  ctx.fill('evenodd')
  ctx.strokeStyle='#2855d4'
  ctx.lineWidth=2*canvas.width/canvas.getBoundingClientRect().width
  ctx.strokeRect(x,y,w,h)
}
function position(e){
  const rect=canvas.getBoundingClientRect()
  return [Math.round(Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width))*canvas.width),
          Math.round(Math.min(1,Math.max(0,(e.clientY-rect.top)/rect.height))*canvas.height)]
}
canvas.onpointerdown=e=>{
  if(!photo)return
  drag=position(e)
  canvas.setPointerCapture(e.pointerId)
}
canvas.onpointermove=e=>{
  if(!drag)return
  const [x,y]=position(e)
  selection=[Math.min(x,drag[0]),Math.min(y,drag[1]),Math.abs(x-drag[0]),Math.abs(y-drag[1])]
  draw()
}
canvas.onpointerup=e=>{
  if(!drag)return
  canvas.onpointermove(e)
  drag=null
  if(selection[2]<5||selection[3]<5){selection=null;draw()}
  read()
}
canvas.onpointercancel=()=>{drag=null;selection=null;draw();read()}
async function read(){
  if(!photo)return
  const id=++request
  const [x,y,w,h]=selection||[0,0,photo.width,photo.height]
  fit=null
  $('apply').disabled=true
  $('repeat').disabled=true
  for(const key of ['err','medium','tiny','msmedium','mstiny','readstate'])message(key,'')
  $('source').value=''
  if(!selection&&w/h<1.5&&h>400){message('readstate','Выделите строку');return}
  const region=document.createElement('canvas')
  const scale=Math.min(1,3000/w,640/h)
  region.width=Math.max(1,Math.round(w*scale))
  region.height=Math.max(1,Math.round(h*scale))
  const c=region.getContext('2d')
  c.fillStyle='white'
  c.fillRect(0,0,region.width,region.height)
  c.drawImage(photo,x,y,w,h,0,0,region.width,region.height)
  message('readstate','Читаем…')
  try{
    const out=await post('/read',await new Promise(resolve=>region.toBlob(resolve)))
    if(id!==request)return
    for(const key of ['medium','tiny']){
      message(key,out[key].text||'Нет текста')
      message('ms'+key,out[key].ms+' мс')
    }
    $('source').value=out.medium.text
    $('repeat').disabled=false
    fit=out.fit
    $('apply').disabled=!fit
    message('readstate',fit?'Проверьте буквы':'Слабый контраст')
  }catch(e){if(id===request){message('err',e.message);message('readstate','')}}
}
async function load(file,active){
  const id=++loadId
  try{
    const image=await createImageBitmap(await file)
    if(id!==loadId){image.close();return}
    if(image.width*image.height>30000000){image.close();throw Error('Слишком большой снимок. Выберите фрагмент до 30 Мп.')}
    photo?.close()
    photo=image
    canvas.width=photo.width;canvas.height=photo.height
    drag=selection=null
    for(const button of $('samples').children)button.classList.toggle('active',button===active)
    draw()
    await read()
  }catch(e){message('err',e.message)}
}
$('upload').onclick=()=>$('photo').click()
$('photo').onchange=e=>{if(e.target.files.length)load(e.target.files[0]);e.target.value=''}
document.addEventListener('paste',e=>{if(e.clipboardData.files.length){e.preventDefault();load(e.clipboardData.files[0])}})
$('reset').onclick=()=>{if(photo){selection=null;draw();read()}}

function hand(){
  return {...pen.withFamily({forms:{},locked:[],seed},$('family').value),width:+$('width').value,slant:+$('slant').value}
}
function render(){
  const {page,absent}=pen.render($('text').value,hand(),{wrap:true,width:Math.min(625,Math.max(210,$('text').value.length*42))})
  $('ink').replaceChildren(page)
  message('angle',hand().slant+'°')
  message('percent',hand().width+'%')
  message('checks',absent.size?'Нет знаков '+[...absent].join(' '):page.querySelectorAll('[data-pen-join]').length+' соединений')
  $('save').disabled=!!absent.size||!$('text').value.trim()
}
$('repeat').onclick=()=>{
  $('text').value=$('source').value
  render()
}
$('apply').onclick=()=>{
  const value=$('source').value.trim()
  if(!value||!fit)return message('err','Введите текст выделенного фрагмента.')
  const {page,absent}=pen.render(value,{...hand(),width:100,slant:fit.slant})
  if(absent.size)return message('err','Проверьте символы '+[...absent].join(' '))
  $('ink').replaceChildren(page)
  const box=page.lastElementChild.getBBox()
  $('slant').value=fit.slant
  $('width').value=Math.round(100*fit.ratio*box.height/Math.max(1,box.width))
  message('err','')
  message('fit','Оценка по «'+value+'». Ширина ограничена диапазоном 80–120 %. Уточните параметры вручную.')
  render()
}
for(const id of ['text','family','slant','width'])$(id).oninput=render
$('redraw').onclick=()=>{seed++;render()}
$('save').onclick=()=>{
  const url=URL.createObjectURL(new Blob([$('ink').firstChild.outerHTML],{type:'image/svg+xml'}))
  const a=document.createElement('a')
  a.href=url;a.download='plottery-hand5.svg';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),3000)
}
$('write').onclick=async()=>{
  const word=$('word').value.trim(),model=$('model').value,seed=trial
  const busy=flag=>{for(const id of ['write','word','model'])$(id).disabled=flag}
  busy(true)
  message('raster','Генерация…')
  message('report','')
  try{
    const result=await post('/write',JSON.stringify({word,model,seed}))
    trial++
    const img=new Image()
    img.alt='Сгенерировано для «'+word+'»'
    img.src='data:image/png;base64,'+result.png
    const match=result.check===word
    $('report').className=match?'':'warn'
    message('report','Для «'+word+'» модель Medium прочитала «'+(result.check||'—')+'» · '+result.seconds+' с · '+result.steps+' шагов')
    if(match)$('raster').replaceChildren(img)
    else{
      const details=document.createElement('details')
      const summary=document.createElement('summary')
      summary.textContent='Чтение не совпало. Показать PNG'
      details.append(summary,img)
      $('raster').replaceChildren(details)
    }
  }catch(e){message('raster',e.message)}
  finally{busy(false)}
}
render()
fetch('/info').then(r=>r.json()).then(info=>{
  if(info.diffusion===false){
    document.querySelector('.experiment').hidden=true
    document.querySelector('main>p').textContent='Распознавание в один поток CPU и подбор штрихов. Фото остаётся на этом компьютере.'
    const review=document.createElement('a')
    review.href='/review'
    review.textContent='Проверить тестовые фрагменты →'
    document.querySelector('header').append(review)
  }
  message('device',info.gpu.length?'Локально · CPU + DirectML':'Локально · CPU')
  for(const [i,sample] of info.samples.entries()){
    const b=document.createElement('button')
    b.textContent=(i===2||i===3?'Строка ':'Слово ')+(i+1)
    b.onclick=()=>load(fetch('/sample/'+sample).then(r=>r.blob()),b)
    $('samples').append(b)
  }
  if(info.samples.length)$('samples').firstChild.click()
  else message('readstate','Загрузите снимок')
})
