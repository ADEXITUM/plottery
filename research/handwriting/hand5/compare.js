import {samples,base,crop,fit} from './fit.js'
const $=id=>document.getElementById(id)
const key='hand5.fit.v1'
let notes={}
try{notes=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
let current=0,mode=1,photo,profile,ready=false,request=0,shown=false
const id=()=>samples[current][0]
const entry=()=>notes[id()]??={first:Math.random()<.5}
const letter=i=>i?'Б':'А'
const votes=['А','Б','Оба похожи','Оба мимо','Неясно']
function buttons(group,labels,action){
  labels.forEach((text,i)=>{
    const b=document.createElement('button')
    b.textContent=text;b.onclick=()=>action(i);$(group).append(b)
  })
}
function active(group,i){
  Array.from($(group).children).forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)))
}
function save(){
  try{localStorage.setItem(key,JSON.stringify(notes))}catch{$('status').textContent='Браузер не сохранил оценки. Скачайте их перед закрытием.'}
}
function sample(where,label,node){
  const row=document.createElement('div'),title=document.createElement('span'),content=document.createElement('div')
  row.className='sample';title.textContent=label;content.append(node);row.append(title,content);$(where).append(row)
}
function pair(where,text){
  $(where).replaceChildren()
  if(!text.trim())return
  for(let i=0;i<2;i++){
    const which=entry().first===(i===0)
    const {page,absent}=window.PocherkPen.render(text,which?profile.hand:base)
    if(absent.size){$(where).textContent='Нет букв для '+[...absent].join(' ');return}
    sample(where,letter(i)+(shown?(which?' · Подбор':' · Обычный'):''),page)
    const box=page.lastElementChild.getBBox()
    page.setAttribute('viewBox',[box.x-5,box.y-5,box.width+10,box.height+10].join(' '))
  }
}
function update(){
  if(!ready)return
  const [author,training,test]=samples[current],line=mode?test:training
  const e=entry(),vote=e[mode],{hand:h,angle}=profile
  active('tabs',current);active('modes',mode);active('vote',vote)
  $('title').textContent='Автор '+String(author).padStart(2,'0')
  $('reveal').textContent=shown?'Скрыть настройки':'Раскрыть варианты'
  $('info').hidden=!shown
  $('info').textContent='Подбор '+letter(e.first?0:1)+' · '+window.PocherkPen.families[h.family].name+' · наклон '+h.slant+'°'+(h.slant!==angle?' (оценка '+angle+'° за пределами движка)':'')+' · ширина '+h.width+'% · интервалы '+h.spacing+' · связность '+h.joins+'% · ритм '+h.rhythm+'% · неровность '+h.roughness+'% · размах '+h.flourish+'%'
  $('source').textContent=line[4]+(mode?'  ·  Эту строку движок не видел при подборе.':'  ·  По этой строке подобраны параметры.')
  pair('view',line[4])
  const original=crop(photo,line)
  original.setAttribute('aria-label','Исходный фрагмент')
  sample('view','Оригинал',original)
  $('view').prepend($('view').lastElementChild)
  pair('extra',document.querySelector('#custom input').value)
  $('note').value=e.note||''
  const done=samples.filter(([a])=>notes[a]?.[1]!=null)
  Array.from($('tabs').children).forEach((b,j)=>b.classList.toggle('done',notes[samples[j][0]]?.[1]!=null))
  $('result').textContent=vote==null?'':('Выбрано «'+votes[vote]+'»'+(shown?' · подбор '+letter(e.first?0:1):''))
  const wins=done.filter(([a])=>notes[a][1]===(notes[a].first?0:1)).length
  const regular=done.filter(([a])=>notes[a][1]===(notes[a].first?1:0)).length
  $('progress').textContent='Проверено '+done.length+' из '+samples.length+(done.length===samples.length?' · подбор '+wins+' · обычный '+regular+' · другое '+(done.length-wins-regular):' · вторая строка')
  $('next').textContent=current===samples.length-1?'К первому автору':'Следующий автор →'
  save()
}
async function select(index){
  const serial=++request
  current=index;ready=false;shown=false;mode=1
  const image=new Image()
  image.src='/page/'+id()
  $('status').textContent='Подбираем параметры…'
  $('view').replaceChildren();$('extra').replaceChildren();$('source').textContent='';$('info').hidden=true
  $('note').disabled=true
  try{
    await image.decode()
    if(request!==serial)return
    photo=image
    const line=samples[index][1]
    profile=fit(crop(photo,line),line[4])
    ready=true;$('status').textContent='';$('note').disabled=false;update()
  }catch{if(request===serial)$('status').textContent='Не удалось открыть образец. Проверьте локальные файлы HWR200.'}
}
buttons('tabs',samples.map(([n])=>'№ '+n),select)
buttons('modes',['Для подбора','Проверка'],i=>{mode=i;update()})
buttons('vote',votes,i=>{if(ready){entry()[mode]=entry()[mode]===i?undefined:i;update()}})
$('next').onclick=()=>select((current+1)%samples.length)
$('note').oninput=()=>{entry().note=$('note').value;save()}
$('reveal').onclick=()=>{shown=!shown;update()}
document.querySelector('#custom input').oninput=()=>{if(ready)pair('extra',document.querySelector('#custom input').value)}
$('download').onclick=()=>{
  const report=samples.filter(([n])=>notes[n]).map(([author])=>{
    const n=notes[author]
    return {author,fit:letter(n.first?0:1),training:votes[n[0]],test:votes[n[1]],note:n.note}
  })
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
  a.download='hand5-reviews.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
select(0)
  active('tabs',current);active('vote',-1);active('modes',mode)
  $('result').textContent='';$('title').textContent='Автор '+String(id()).padStart(2,'0')
