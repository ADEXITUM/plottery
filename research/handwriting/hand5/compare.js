import {validation} from './validation.js'
import {matchPhoto} from './photo.js'
import {samples as oldSamples,base,crop,fit,mixedFit,expandedFit,compactFit} from './fit.js'
const $=id=>document.getElementById(id)
const version=['#v2','#v3','#v4','#v5'].indexOf(location.hash)+2
const samples=version===5?validation:oldSamples
if(version===5){
  $('fifth').href='#v4';$('fifth').textContent='Четвёртая проба'
  document.querySelector('h1+p').textContent='Сравните две версии на новой строке. V4 подбирает по одной строке, V5 по двум. Порядок случайный.'
}
const fitted=new Map()
const key='hand5.fit.v'+version
window.addEventListener('hashchange',()=>location.reload())
if(version>1){
  document.querySelector('h1').textContent='Похож ли почерк? '+['Вторая','Третья','Четвёртая','Пятая'][version-2]+' проба'
  $('version').href='#v1'
  $('version').textContent='Первая проба'
  if(version>=3){
    $('third').href='#v2'
    $('third').textContent='Вторая проба'
  }
  if(version>=4){
    $('view').className='full'
    $('fourth').href='#v3'
    $('fourth').textContent='Третья проба'
  }
  $('custom').querySelector('summary').textContent='Проверить на абзаце или написать своё'
  const input=$('custom').querySelector('input')
  input.maxLength=200
  input.value='То, что мы видим в тетради, не всегда заметно в одном слове. Сегодня мы снова будем писать от руки. Много тонких линий, много повторов.'
  $('extra').className='paragraph'
  if(version>=4){
    const presets=document.createElement('div')
    presets.className='choice'
    const samples={'Абзац':input.value,'Соединения':'молоко молоко молоко, волна волна волна, линии на полях, тонкие тени, лето и ветер. minimum, minute, morning, hello, letter, little.',
      'English':'When the morning light falls on a page, the little letters begin to dance. A quick brown fox jumps over the lazy dog.'}
    for(const [name,text] of Object.entries(samples)){
      const button=document.createElement('button')
      button.textContent=name
      button.onclick=()=>{input.value=text;input.dispatchEvent(new Event('input'))}
      presets.append(button)
    }
    input.before(presets)
  }
}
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
    const wrap=version>1&&where==='extra'
    const {page,absent}=window.PocherkPen.render(text,which?profile.hand:profile.reference??base,wrap?{wrap,width:600}:{})
    if(absent.size){$(where).textContent='Нет букв для '+[...absent].join(' ');return}
    sample(where,letter(i)+(shown?(version===5?(which?' · V5':' · V4'):(which?' · Подбор':' · Обычный')):''),page)
    const box=page.lastElementChild.getBBox()
    page.setAttribute('viewBox',[box.x-5,box.y-5,Math.max(wrap?550:0,box.width+10),box.height+10].join(' '))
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
  const tilt=version>1?'наклон образца '+angle+'° · настройка пера '+h.slant+'°':
    'наклон '+h.slant+'°'+(h.slant!==angle?' (оценка '+angle+'° за пределами движка)':'')
  const family=window.PocherkPen.families[h.family].name
  const style=version>=4?family:h.semi?'Полупечатный':h.quick?'Беглый':family
  $('info').textContent=(version===5?'V5 ':'Подбор ')+letter(e.first?0:1)+' · '+style+' · '+tilt+' · ширина '+h.width+'% · интервалы '+h.spacing+' · связность '+h.joins+'% · ритм '+h.rhythm+'% · неровность '+h.roughness+'% · размах '+h.flourish+'%'
  if(version>1){
    const forms=Object.keys(version>=4?h.forms:{...h.forms,...h.personalForms})
    $('info').textContent+=forms.length?' · изменены буквы '+forms.join(' '):' · базовые формы букв'
  }
  $('source').textContent=line[4]+(mode?'  ·  Эту строку движок не видел при подборе.':'  ·  По этой строке подобраны параметры.')
  pair('view',line[4])
  const original=crop(photo,line)
  original.setAttribute('aria-label','Исходный фрагмент')
  sample('view','Оригинал',original)
  $('view').prepend($('view').lastElementChild)
  if(version===5&&!mode)sample('view','Ещё для V5',crop(photo,samples[current][3]))
  if($('custom').open)pair('extra',document.querySelector('#custom input').value)
  $('note').value=e.note||''
  const done=samples.filter(([a])=>notes[a]?.[1]!=null)
  Array.from($('tabs').children).forEach((b,j)=>b.classList.toggle('done',notes[samples[j][0]]?.[1]!=null))
  $('result').textContent=vote==null?'':('Выбрано «'+votes[vote]+'»'+(shown?' · подбор '+letter(e.first?0:1):''))
  const wins=done.filter(([a])=>notes[a][1]===(notes[a].first?0:1)).length
  const regular=done.filter(([a])=>notes[a][1]===(notes[a].first?1:0)).length
  $('progress').textContent='Проверено '+done.length+' из '+samples.length+(done.length===samples.length?' · подбор '+wins+' · обычный '+regular+' · другое '+(done.length-wins-regular):' · проверка')
  if(version===5)$('progress').textContent=$('progress').textContent.replace('подбор','V5').replace('обычный','V4')
  $('next').textContent=current===samples.length-1?'К первому автору':'Следующий автор →'
  save()
}
async function select(index){
  const serial=++request
  current=index;ready=false;shown=false;mode=1
  active('tabs',current);active('vote',-1);active('modes',mode)
  $('result').textContent='';$('title').textContent='Автор '+String(id()).padStart(2,'0')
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
    if(version===5&&!fitted.has(index)){
      const reference=compactFit(crop(image,line),line[4]).hand
      const {hands,angle}=await matchPhoto([line,samples[index][3]].map(row=>({canvas:crop(image,row),text:row[4]})))
      if(serial!==request)return
      fitted.set(index,{hand:hands[0],reference,angle})
    }
    if(!fitted.has(index))fitted.set(index,[fit,mixedFit,expandedFit,compactFit][version-1](crop(photo,line),line[4]))
    profile=fitted.get(index)
    ready=true;$('status').textContent='';$('note').disabled=false;update()
  }catch(e){console.error(e);if(request===serial)$('status').textContent='Не удалось открыть образец. Проверьте локальные файлы HWR200.'}
}
buttons('tabs',samples.map(([n])=>'№ '+n),select)
buttons('modes',['Для подбора','Проверка'],i=>{mode=i;update()})
buttons('vote',votes,i=>{if(ready){entry()[mode]=entry()[mode]===i?undefined:i;update()}})
$('next').onclick=()=>select((current+1)%samples.length)
$('note').oninput=()=>{entry().note=$('note').value;save()}
$('reveal').onclick=()=>{shown=!shown;update()}
$('custom').ontoggle=()=>{if(ready&&$('custom').open)pair('extra',document.querySelector('#custom input').value)}
document.querySelector('#custom input').oninput=()=>{if(ready)pair('extra',document.querySelector('#custom input').value)}
$('download').onclick=()=>{
  const report=samples.filter(([n])=>notes[n]).map(([author])=>{
    const n=notes[author]
    return {author,fit:letter(n.first?0:1),training:votes[n[0]],test:votes[n[1]],note:n.note}
  })
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}))
  a.download='hand5-reviews'+(version===1?'':'-v'+version)+'.json'
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
select(0)
