import {transcribe} from './decode.js'
import {needed,hasFiles,clearModels,install} from './models.js'

const $=id=>document.getElementById(id)
const audio=$('audio'),draft=$('transcript')
let blob,url,worker,active,recording,mode='file',elapsed=0,dirty=false
const embedded=parent!==window
if(embedded){
  document.body.classList.add('embedded')
  if(window.frameElement){
    const root=parent.document.documentElement
    const sync=()=>{
      const styles=parent.getComputedStyle(root)
      for(const key of ['bg','surface','text','muted','line','btn','btn-text','accent','tint','shadow'])
        document.documentElement.style.setProperty('--'+key,styles.getPropertyValue('--'+key))
      document.documentElement.style.fontFamily=styles.fontFamily
      document.documentElement.style.colorScheme=root.dataset.theme==='tide'?'dark':'light'
    }
    sync()
    const observer=new MutationObserver(sync)
    observer.observe(root,{attributes:true,attributeFilter:['data-theme']})
    addEventListener('pagehide',()=>observer.disconnect())
  }
  new ResizeObserver(()=>parent.postMessage({kind:'plottery-audio-height',height:document.body.offsetHeight+2},location.origin)).observe(document.body)
}else if(document.documentElement.hasAttribute('data-lab')){
  $('home').href='/';$('home').textContent='Почерк по фото →'
}
const hint=$('hint'),tip=$('tip')
function help(show){tip.hidden=!show}
hint.onpointerenter=hint.onfocus=hint.onclick=()=>help(true)
hint.onpointerleave=hint.onblur=()=>help(false)
document.addEventListener('keydown',event=>{
  if(event.key!=='Escape')return
  if(!tip.hidden){event.preventDefault();help(false)}
  else if(embedded){
    event.preventDefault()
    parent.postMessage({kind:'plottery-audio-escape'},location.origin)
  }
})
document.addEventListener('pointerdown',e=>{if(!hint.contains(e.target))help(false)})

const size=$('size')
const mb=bytes=>(bytes/1e6).toFixed(1).replace('.',',')+' МБ'
let remaining=null,installing=false
async function inspect(){
  remaining=null
  $('start').disabled=true
  try{
    const selected=size.value
    const [bytes,any]=await Promise.all([needed(selected),hasFiles()])
    if(size.value!==selected)return
    remaining=bytes
    $('clear').hidden=!any
    $('storage').textContent=bytes?'Для первого запуска нужно скачать '+mb(bytes)+' с учётом компонентов.':'Модель на устройстве · доступна без сети'
    $('start').textContent=bytes?'Скачать и распознать':'Распознать на компьютере'
    refresh()
  }catch{status('Нужно разрешить хранение данных сайта в браузере.',true)}
}
function unload(){
  worker?.terminate()
  worker=null
}
size.onchange=()=>{unload();inspect()}
$('clear').onclick=async()=>{
  if(active||recording)return
  unload()
  try{
    await clearModels()
    await inspect()
    status('Модели и компоненты удалены. Текст остался в поле.')
  }catch{status('Не удалось очистить файлы моделей.',true)}
}

let workers=1
function progress({phase,total,start,end,tokens,seconds,threads,delta}){
  if(phase==='partial'){
    const preview=$('partial')
    preview.textContent=(preview.textContent+delta).slice(-180)
    return
  }
  if(threads)workers=threads
  if(phase==='loading'){
    status('Запускаем Whisper на устройстве…')
    return
  }
  if(tokens===0||seconds!=null){
    const time=Math.max(elapsed,Math.min(end,start+(seconds??0)))
    if(total>0&&Number.isFinite(total)){
      const fraction=Math.min(.999,time/total)
      $('progress').value=fraction
      status('Распознаём '+clock(time)+' из '+clock(total)+' · '+Math.floor(fraction*100)+'%')
    }else status('Распознаём с '+clock(start))
  }
  $('tokens').textContent=(tokens?'Токенов во фрагменте · '+tokens:'Анализируем фрагмент…')+' · Потоков CPU '+workers
}
function clock(seconds){
  const s=Math.floor(seconds)
  return [Math.floor(s/3600),Math.floor(s/60)%60,s%60].slice(s<3600?1:0).map(x=>String(x).padStart(2,'0')).join(':')
}
function status(message,error=false){
  $('status').classList.toggle('error',error)
  $('status').textContent=message
}
function refresh(){
  const busy=!!active
  if(!busy)$('partial').textContent=''
  document.body.dataset.unsaved=String(busy||!!recording||!!(blob?.recorded&&!blob.saved)||!!(dirty&&draft.value))
  document.body.dataset.unsavedRecording=String(!!recording||!!(blob?.recorded&&!blob.saved))
  if(embedded)parent.postMessage({kind:'plottery-audio-state',text:busy?'':draft.value,busy,recording:!!recording},location.origin)
  $('pick').hidden=mode!=='file'
  $('recorder').hidden=mode!=='mic'
  $('player').hidden=mode!=='player'
  $('fromFile').setAttribute('aria-pressed',String(mode==='file'||mode==='player'&&!blob?.recorded))
  $('fromMic').setAttribute('aria-pressed',String(mode==='mic'||mode==='player'&&!!blob?.recorded))
  for(const id of ['fromMic','fromFile','size','clear','drop','file','change'])$(id).disabled=busy||!!recording
  $('record').hidden=!!recording
  $('finish').hidden=$('pause').hidden=!recording?.device
  $('pause').textContent=recording?.device?.state==='paused'?'Продолжить':'Пауза'
  $('start').disabled=!blob||busy||remaining===null
  $('change').hidden=busy
  $('start').hidden=busy
  $('cancel').hidden=!busy||!blob
  $('progress').hidden=!busy||!blob
  $('output').hidden=!draft.value&&document.activeElement!==draft
  $('micHint').textContent=recording?.device?'Нажмите «Готово», чтобы прослушать и сохранить запись.':'Доступ к микрофону понадобится после нажатия «Начать запись».'
  draft.readOnly=busy
  $('copy').disabled=$('save').disabled=!draft.value
  $('length').textContent=draft.value.length.toLocaleString('ru')+' зн.'
}
function show(source){
  if(recording||active)return
  audio.pause()
  mode=source
  status('')
  refresh()
}
$('fromFile').onclick=()=>show(blob&&!blob.recorded?'player':'file')
$('fromMic').onclick=()=>show(blob?.recorded?'player':'mic')
$('change').onclick=()=>show(blob.recorded?'mic':'file')
$('drop').onclick=()=>$('file').click()
$('drop').ondragover=event=>{event.preventDefault();$('drop').classList.add('over')}
$('drop').ondragleave=()=>$('drop').classList.remove('over')
$('drop').ondrop=event=>{
  event.preventDefault();$('drop').classList.remove('over')
  if(!active)choose(event.dataTransfer.files[0])
}
function choose(file,recorded=false){
  if(!file?.size){status('Запись пуста. Попробуйте ещё раз.',true);return}
  if(url)URL.revokeObjectURL(url)
  const ogg=/\.(ogg|oga|opus)$/i.test(file.name)
  blob={data:ogg?file.slice(0,file.size,'audio/ogg'):file,name:file.name,recorded}
  // Chrome's streaming WebM header may have no duration. Ask the media
  // element to find the end and rewind before enabling normal seeking.
  audio.onseeked=null
  audio.onloadedmetadata=()=>{
    if(audio.duration!==Infinity||!audio.paused)return
    audio.onseeked=()=>{audio.onseeked=null;if(audio.paused)audio.currentTime=0}
    audio.currentTime=Number.MAX_SAFE_INTEGER
  }
  audio.src=url=URL.createObjectURL(blob.data)
  $('name').textContent=file.name
  $('saveAudio').hidden=!recorded
  $('times').replaceChildren()
  $('copy').textContent='Скопировать'
  mode='player'
  status(draft.value?'Новая запись готова. Внизу пока текст предыдущего распознавания.':'')
  refresh();inspect()
}
$('file').onchange=event=>{
  const file=event.target.files[0]
  if(file)choose(file)
  event.target.value=''
}
function append({text,chunks}){
  $('partial').textContent=''
  if(text){
    if(!draft.value)draft.value=text
    else draft.value+='\n'+text
    dirty=true
  }
  for(const part of chunks){
    const b=document.createElement('button'),time=document.createElement('time')
    time.textContent=clock(part.time)
    b.append(time,document.createTextNode(part.text))
    b.onclick=()=>{audio.currentTime=part.time;audio.play().catch(()=>status('Не удалось воспроизвести этот фрагмент.',true))}
    $('times').append(b)
  }
  refresh()
}
$('cancel').onclick=()=>{
  active?.abort()
  unload()
  active=null
  $('tokens').textContent=''
  status(installing?'Загрузка остановлена. Скачанные файлы можно использовать при повторе.':'Остановлено на '+clock(elapsed)+'. Готовый текст остался в поле.')
  installing=false
  refresh();inspect()
}
$('start').onclick=async()=>{
  if(!blob||active)return
  if(draft.value&&dirty&&!confirm('Заменить текст в поле новой расшифровкой? Сохраните правки перед заменой.'))return
  const controller=active=new AbortController()
  let start
  let first=true
  elapsed=0
  $('progress').removeAttribute('value')
  audio.pause()
  status('Подготовка…')
  refresh()
  try{
    installing=true
    await install(size.value,controller.signal,(n,total)=>{
      if(active!==controller)return
      $('progress').value=n/total
      status('Загрузка · '+mb(n)+' из '+mb(total)+' · '+Math.floor(100*n/total)+'%')
    })
    if(active!==controller)return
    installing=false
    $('progress').removeAttribute('value')
    status('Читаем запись…')
    await inspect()
    if(active!==controller)return
    start=performance.now()
    worker??=new Worker('./worker.js',{type:'module'})
    for await(const item of transcribe(blob.data,worker,controller.signal,size.value,progress)){
      if(active!==controller)return
      if(first){
        first=false
        draft.value='';$('times').replaceChildren()
        $('copy').textContent='Скопировать'
      }
      append(item)
      elapsed=item.end
      if(Number.isFinite(item.total)&&item.total>0){
        $('progress').value=Math.min(1,elapsed/item.total)
        status('Распознано '+clock(elapsed)+' из '+clock(item.total)+' · '+Math.floor($('progress').value*100)+'%')
      }else status('Распознано '+clock(elapsed))
    }
    if(active===controller){
      status(draft.value?'Готово · Запись '+clock(elapsed)+' · Обработка '+clock((performance.now()-start)/1000):'Речь не найдена.')
      if(draft.value&&embedded)requestAnimationFrame(()=>$('output').scrollIntoView({block:'nearest'}))
    }
  }catch(e){
    if(active!==controller)return
    worker?.terminate();worker=null
    if(installing){
      status(e.name==='QuotaExceededError'?'Не хватает места. Освободите место или выберите Base.':'Загрузка не завершена. Проверьте сеть и повторите. Готовые файлы сохранятся.',true)
      return
    }
    const message=/^(Этот аудио|Не удалось запустить|Частота звука|Пустая аудио)/.test(e.message)?e.message:'Не удалось прочитать файл. Проверьте формат и целостность записи.'
    status(message+(elapsed?' Полученный текст сохранён в поле.':''),true)
  }finally{
    if(active===controller){active=null;installing=false;$('tokens').textContent='';refresh();inspect()}
  }
}
function download(data,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(data);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
$('saveAudio').onclick=()=>{download(blob.data,blob.name);blob.saved=true;refresh()}
$('save').onclick=()=>{
  download(new Blob([draft.value],{type:'text/plain;charset=utf-8'}),'Расшифровка.txt')
  dirty=false;refresh()
}
draft.oninput=()=>{dirty=true;$('copy').textContent='Скопировать';refresh()}
$('copy').onclick=async()=>{
  try{await navigator.clipboard.writeText(draft.value);$('copy').textContent='Скопировано'}
  catch{draft.select()}
}

// Mirror a short history of real RMS levels around the centre of the strip.
const canvas=document.querySelector('canvas'),ctx=canvas.getContext('2d')
function wave(levels=[]){
  const {width:w,height:h}=canvas.getBoundingClientRect()
  const dpr=Math.min(devicePixelRatio||1,2)
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
  }
  ctx.setTransform(dpr,0,0,dpr,0,0)
  ctx.clearRect(0,0,w,h)
  ctx.lineCap='round';ctx.lineWidth=3
  for(let i=0;i<w/14;i++){
    const amplitude=levels[i]??0
    const height=1+amplitude*(h/2-5)
    ctx.strokeStyle=amplitude>.04?'#96ecc5':'#6b9d8e'
    for(const side of [-1,1]){
      const x=w/2+side*(i*7+3)
      ctx.beginPath();ctx.moveTo(x,h/2-height);ctx.lineTo(x,h/2+height);ctx.stroke()
    }
  }
}
new ResizeObserver(()=>wave(recording?.levels)).observe(canvas)
function release(r){
  clearInterval(r.tick)
  r.stream?.getTracks().forEach(track=>track.stop())
  r.context?.close().catch(()=>{})
  if(recording===r)recording=null
  $('state').textContent='Микрофон выключен'
  $('timer').textContent='00:00'
  wave();refresh()
}
$('record').onclick=async()=>{
  if(recording)return
  if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){
    status('Браузер не поддерживает запись здесь. Откройте страницу на 127.0.0.1 в Chrome.',true)
    return
  }
  const r=recording={parts:[],levels:[],ms:0}
  refresh();status('Разрешите доступ к микрофону в браузере.')
  try{
    r.stream=await navigator.mediaDevices.getUserMedia({audio:true})
    if(recording!==r){r.stream.getTracks().forEach(track=>track.stop());return}
    r.context=new AudioContext()
    const analyser=r.context.createAnalyser()
    r.context.createMediaStreamSource(r.stream).connect(analyser)
    const data=new Float32Array(analyser.fftSize)
    const mimeType=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t))
    const device=r.device=new MediaRecorder(r.stream,mimeType?{mimeType}:undefined)
    device.ondataavailable=e=>{if(e.data.size)r.parts.push(e.data)}
    device.onerror=()=>{r.failed=true;release(r);status('Запись прервана. Проверьте микрофон.',true)}
    device.onstop=()=>{
      if(r.failed||recording!==r)return
      const type=r.parts[0]?.type||device.mimeType
      const ext=type.includes('ogg')?'ogg':type.includes('mp4')?'m4a':'webm'
      release(r)
      choose(new File(r.parts,'Запись '+new Date().toLocaleTimeString('ru').replaceAll(':','-')+'.'+ext,{type}),true)
    }
    device.start(1000)
    r.start=performance.now()
    $('state').textContent='Идёт запись'
    status('')
    refresh()
    r.tick=setInterval(()=>{
      if(device.state!=='recording')return
      $('timer').textContent=clock((r.ms+performance.now()-r.start)/1000)
      analyser.getFloatTimeDomainData(data)
      let sum=0
      for(const x of data)sum+=x*x
      r.levels.unshift(Math.min(1,Math.sqrt(sum/data.length)*7))
      r.levels.length=Math.min(r.levels.length,52)
      wave(r.levels)
    },matchMedia('(prefers-reduced-motion: reduce)').matches?300:50)
  }catch(e){
    release(r)
    status(e.name==='NotAllowedError'?'Доступ к микрофону закрыт. Разрешите его в настройках сайта.':'Микрофон недоступен. Проверьте подключение и настройки браузера.',true)
  }
}
$('pause').onclick=()=>{
  const r=recording
  if(r?.device?.state==='recording'){
    r.ms+=performance.now()-r.start
    r.device.pause()
    $('state').textContent='На паузе'
  }else if(r?.device?.state==='paused'){
    r.start=performance.now()
    r.device.resume()
    $('state').textContent='Идёт запись'
  }
  refresh()
}
$('finish').onclick=()=>{
  if(recording?.device&&recording.device.state!=='inactive')recording.device.stop()
}
window.addEventListener('pagehide',()=>{
  if(recording)release(recording)
  if(active)$('cancel').click()
  worker?.terminate();worker=null
})
refresh()
inspect()
