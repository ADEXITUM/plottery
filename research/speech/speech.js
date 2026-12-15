import {transcribe} from './decode.js'

const $=id=>document.getElementById(id)
const audio=$('audio'),draft=$('transcript')
let blob,url,worker,active,recording,mode='file',elapsed=0,dirty=false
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
  $('pick').hidden=mode!=='file'
  $('recorder').hidden=mode!=='mic'
  $('player').hidden=mode!=='player'
  $('fromFile').setAttribute('aria-pressed',String(mode==='file'||mode==='player'&&!blob?.recorded))
  $('fromMic').setAttribute('aria-pressed',String(mode==='mic'||mode==='player'&&!!blob?.recorded))
  for(const id of ['fromMic','fromFile','example','drop','file','change'])$(id).disabled=busy||!!recording
  $('record').hidden=!!recording
  $('finish').hidden=$('pause').hidden=!recording?.device
  $('pause').textContent=recording?.device?.state==='paused'?'Продолжить':'Пауза'
  $('start').disabled=!blob||busy
  $('start').hidden=busy
  $('cancel').hidden=!busy||!blob
  $('progress').hidden=!busy||!blob
  $('output').hidden=!(busy&&blob)&&!draft.value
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
function choose(file,example=false,recorded=false){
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
  $('reference').hidden=!example
  $('saveAudio').hidden=!recorded
  $('times').replaceChildren()
  $('copy').textContent='Скопировать'
  mode='player'
  status(draft.value?'Новая запись готова. Внизу пока текст предыдущего распознавания.':'')
  refresh()
}
$('file').onchange=event=>{
  const file=event.target.files[0]
  if(file)choose(file)
  event.target.value=''
}
$('example').onclick=async()=>{
  active=new AbortController()
  const controller=active
  status('Открываем пример…')
  refresh()
  try{
    const response=await fetch('./example.wav',{signal:active.signal})
    if(!response.ok)throw Error()
    const sample=await response.blob()
    if(active===controller)choose(new File([sample],'Пример на русском.wav',{type:'audio/wav'}),true)
  }catch{status('Нет локального примера. Выберите свою запись.',true)}
  finally{active=null;refresh()}
}

function append({text,chunks}){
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
  worker?.terminate();worker=null
  active=null
  status('Остановлено на '+clock(elapsed)+'. Готовый текст остался в поле.')
  refresh()
}
$('start').onclick=async()=>{
  if(!blob||active)return
  if(draft.value&&dirty&&!confirm('Заменить текст в поле новой расшифровкой? Сохраните правки перед заменой.'))return
  const controller=active=new AbortController()
  const start=performance.now()
  let first=true
  elapsed=0
  $('progress').removeAttribute('value')
  audio.pause()
  status('Готовим звук и загружаем Whisper…')
  refresh()
  try{
    worker??=new Worker('./worker.js',{type:'module'})
    for await(const item of transcribe(blob.data,worker,controller.signal)){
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
    if(active===controller)status(draft.value?'Готово · Запись '+clock(elapsed)+' · Обработка '+clock((performance.now()-start)/1000):'Речь не найдена.')
  }catch(e){
    if(active!==controller)return
    worker?.terminate();worker=null
    const message=/^(Этот аудио|Не удалось запустить|Частота звука|Пустая аудио)/.test(e.message)?e.message:'Не удалось прочитать файл. Проверьте формат и целостность записи.'
    status(message+(elapsed?' Полученный текст сохранён в поле.':''),true)
  }finally{
    if(active===controller){active=null;refresh()}
  }
}
function download(data,name){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(data);a.download=name;a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
$('saveAudio').onclick=()=>download(blob.data,blob.name)
$('save').onclick=()=>{
  download(new Blob([draft.value],{type:'text/plain;charset=utf-8'}),'Расшифровка.txt')
  dirty=false
}
draft.oninput=()=>{dirty=true;$('copy').textContent='Скопировать';$('length').textContent=draft.value.length.toLocaleString('ru')+' зн.';$('copy').disabled=$('save').disabled=!draft.value}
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
      choose(new File(r.parts,'Запись '+new Date().toLocaleTimeString('ru').replaceAll(':','-')+'.'+ext,{type}),false,true)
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
