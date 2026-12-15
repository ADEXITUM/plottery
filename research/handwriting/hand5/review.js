const $=id=>document.getElementById(id)
const labels={clear:'Читается',hard:'С трудом',unreadable:'Не разобрать',crop:'Обрезано'}
const key='plottery.hand5.review.24.v1'
let marks=JSON.parse(localStorage.getItem(key)||'{}'),items=[],page=0,busy=false,report
const el=(name,text)=>{const n=document.createElement(name);n.textContent=text;return n}
function update(){
  const n=Object.keys(marks).length
  $('count').textContent=n+' из '+items.length
  $('progress').max=items.length||1
  $('progress').value=n
  $('back').disabled=!page
  $('forward').disabled=$('next').disabled=(page+1)*4>=items.length
  $('run').disabled=busy||!n
  $('save').disabled=!n
  $('skip').disabled=n===items.length
  $('page').value=String(page)
  for(const option of $('page').options){
    const group=items.slice(option.value*4,option.value*4+4)
    option.textContent='Лист '+(+option.value+1)+' · '+group.filter(r=>marks[r.id]).length+'/'+group.length
  }
  document.querySelectorAll('article').forEach(a=>a.classList.remove('focus'))
  const first=[...document.querySelectorAll('article')].find(a=>!marks[a.dataset.id])
  first?.classList.add('focus')
}
function changed(){
  localStorage.setItem(key,JSON.stringify(marks))
  $('result').hidden=true
  report=null
  update()
  if(!busy&&items.length&&items.every(it=>marks[it.id]))$('status').textContent='Все снимки оценены. Можно запустить повторную проверку.'
}
function card(item){
  const {id,kind,label}=item
  const a=el('article','')
  a.dataset.id=id
  const header=el('div','')
  header.className='row'
  const undo=el('button','Снять оценку')
  undo.onclick=()=>{delete marks[id];a.replaceWith(card(item));changed()}
  undo.hidden=!marks[id]
  undo.style.cssText='font-size:12px;padding:2px 7px'
  header.append(el('small',(kind==='word'?'Слово':'Строка')+' · № '+(id+1)),undo)
  const btn=el('button','')
  btn.className='photo'
  const img=el('img','')
  img.src='/crop/'+id
  img.alt='Фрагмент '+(id+1)
  btn.append(img)
  btn.onclick=()=>{
    $('zoom').src=img.src
    $('zoomTitle').textContent='Фрагмент '+(id+1)
    document.querySelector('dialog').showModal()
  }
  const choices=el('div','')
  choices.className='choices'
  for(const [quality,text] of Object.entries(labels)){
    const b=el('button',text)
    b.setAttribute('aria-pressed',String(marks[id]?.quality===quality))
    b.onclick=()=>{
      marks[id]={quality,label:marks[id]?.label||label}
      a.replaceWith(card(item))
      changed()
    }
    choices.append(b)
  }
  const edit=el('div','')
  edit.className='edit'
  if(['clear','hard'].includes(marks[id]?.quality)){
    const input=el('input','')
    input.value=marks[id].label
    input.maxLength=200
    input.setAttribute('aria-label','Подпись '+(id+1))
    input.oninput=()=>{marks[id].label=input.value;changed()}
    edit.append(el('small','Подпись'),input)
  }else edit.append(el('small',marks[id]?'Исключено из проверки текста':'Без оценки'))
  a.append(header,btn,choices,edit)
  return a
}
function show(n){
  page=n
  $('items').replaceChildren(...items.slice(page*4,page*4+4).map(card))
  update()
  window.scrollTo(0,0)
}
function firstPending(){
  const i=items.findIndex(i=>!marks[i.id])
  show(i===-1?0:Math.floor(i/4))
}
$('skip').onclick=firstPending
$('close').onclick=()=>document.querySelector('dialog').close()
$('back').onclick=()=>show(page-1)
$('forward').onclick=$('next').onclick=()=>show(page+1)
$('page').onchange=e=>show(+e.target.value)
document.addEventListener('keydown',e=>{
  if(e.target.matches('input,select')||document.querySelector('dialog[open]')||e.ctrlKey||e.altKey||e.repeat)return
  if(/^[1-4]$/.test(e.key))document.querySelectorAll('article.focus .choices button')[Number(e.key)-1]?.click()
  if(e.key==='ArrowRight')$('forward').click()
  if(e.key==='ArrowLeft')$('back').click()
})
function table(header,rows){
  const table=el('table','')
  for(const [i,cells] of [header,...rows].entries()){
    const tr=el('tr','')
    for(const cell of cells)tr.append(el(i?'td':'th',cell))
    table.append(tr)
  }
  return table
}
function display(data){
  const out=$('result')
  const counts=Object.keys(labels).map(k=>labels[k]+' — '+data.rows.filter(r=>r.quality===k).length)
  const cells=[]
  for(const group of data.summary)for(const name of ['medium','tiny']){
    const v=group[name]
    cells.push([group.kind==='word'?'Слова':'Строки',labels[group.quality],name,v.exact+' из '+group.n,
      (100*v.errors/group.chars).toFixed(1)+' %',v.ms+' мс'])
  }
  out.replaceChildren(el('p',counts.join(' · ')))
  if(cells.length){
    out.append(table(['Что','Оценка','Модель','Точно','Ошибки символов','Медиана'],cells))
    const details=el('details','')
    details.append(el('summary','Разобрать ответы моделей'),table(['№','Подпись','Medium','Tiny'],
      data.rows.filter(r=>r.medium).map(r=>[r.id+1,r.reference,r.medium.text,r.tiny.text])))
    out.append(details)
  }
  out.hidden=false
  out.scrollIntoView({block:'nearest'})
}
$('run').onclick=async()=>{
  const snapshot=JSON.stringify(marks)
  busy=true
  update()
  $('status').textContent='Модели читают отмеченные фрагменты…'
  try{
    const response=await fetch('/evaluate',{method:'POST',body:snapshot})
    const data=await response.json()
    if(!response.ok)throw Error(data.error)
    if(snapshot!==JSON.stringify(marks))throw Error('Оценки изменились. Запустите проверку ещё раз.')
    report=data
    display(data)
    $('status').textContent='Повторная проверка завершена. Скачивание оценок включает результаты.'
  }catch(e){$('status').textContent=e.message}
  finally{busy=false;update()}
}
$('save').onclick=()=>{
  const url=URL.createObjectURL(new Blob([JSON.stringify({marks,report},null,2)],{type:'application/json'}))
  const a=el('a','')
  a.href=url;a.download='hand5-review.json';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),3000)
}
fetch('/set').then(r=>r.json()).then(data=>{
  items=data
  for(let n=0;n<Math.ceil(items.length/4);n++)$('page').add(new Option('',String(n)))
  if(!items.length)$('status').textContent='Сначала подготовьте тестовые фрагменты.'
  firstPending()
})
