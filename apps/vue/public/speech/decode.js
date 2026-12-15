import {loadModule} from './models.js'
let decoder

// Keep one window in memory. Cut near the middle of a quiet interval so
// adjoining windows cover the source exactly once without overlap duplicates.
function quietCut(samples,rate){
  const step=Math.round(rate*.04)
  let start=0,best=Infinity
  for(let i=25*rate;i+4*step<=samples.length;i+=step){
    let energy=0
    for(let j=i;j<i+4*step;j+=4)energy+=samples[j]*samples[j]
    if(energy<=best){start=i+2*step;best=energy}
  }
  return start
}

async function resample(samples,rate){
  if(rate===16000)return samples.slice()
  const ctx=new OfflineAudioContext(1,Math.max(1,Math.round(samples.length*16000/rate)),16000)
  const buffer=ctx.createBuffer(1,samples.length,rate)
  buffer.copyToChannel(samples,0)
  const source=ctx.createBufferSource()
  source.buffer=buffer;source.connect(ctx.destination);source.start()
  return (await ctx.startRendering()).getChannelData(0)
}

export async function* windows(file,signal){
  const {Input,BlobSource,ALL_FORMATS,AudioBufferSink}=decoder??=await loadModule('mediabunny.mjs')
  const input=new Input({formats:ALL_FORMATS,source:new BlobSource(file)})
  try{
    const track=await input.getPrimaryAudioTrack()
    if(!track||!await track.canDecode())throw Error('Этот аудиокодек недоступен в браузере.')
    const sink=new AudioBufferSink(track)
    const total=await input.computeDuration()
    let rate,window,used=0,offset=0
    async function take(n){
      const pcm=await resample(window.subarray(0,n),rate)
      const start=offset/rate
      offset+=n;used-=n;window.copyWithin(0,n,n+used)
      return {pcm,start,end:offset/rate,total}
    }
    for await(const {buffer} of sink.buffers()){
      signal.throwIfAborted()
      if(!window){
        rate=buffer.sampleRate
        window=new Float32Array(rate*30)
      }
      if(rate!==buffer.sampleRate)throw Error('Частота звука меняется внутри записи.')
      const channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i))
      let pos=0
      while(pos<buffer.length){
        // Only split when more data follows. Exactly 30 seconds fits in Whisper.
        if(used===window.length){
          yield await take(quietCut(window,rate))
          signal.throwIfAborted()
        }
        const n=Math.min(window.length-used,buffer.length-pos)
        window.fill(0,used,used+n)
        for(const c of channels)for(let i=0;i<n;i++)window[used+i]+=c[pos+i]/channels.length
        used+=n;pos+=n
      }
    }
    if(used)yield await take(used)
    if(!offset)throw Error('Пустая аудиозапись.')
  }finally{input.dispose()}
}

function infer(worker,pcm,signal,size,notify){
  return new Promise((resolve,reject)=>{
    const abort=()=>reject(signal.reason)
    signal.throwIfAborted()
    signal.addEventListener('abort',abort,{once:true})
    const fail=()=>reject(Error('Не удалось запустить Whisper. Проверьте локальные файлы модели и поддержку WASM.'))
    worker.onerror=fail
    worker.onmessage=({data})=>{
      if(data.phase)return notify(data)
      signal.removeEventListener('abort',abort)
      if(data.error)fail()
      else resolve(data)
    }
    worker.postMessage({pcm,size},[pcm.buffer])
  })
}

export async function* transcribe(file,worker,signal,size,progress=()=>{}){
  for await(const {pcm,start,end,total} of windows(file,signal)){
    signal.throwIfAborted()
    const result=pcm.some(x=>Math.abs(x)>.0001)?await infer(worker,pcm,signal,size,info=>progress({start,end,total,...info})):{text:'',chunks:[]}
    const text=result.text.trim()
    const chunks=(result.chunks??[]).map(({text,timestamp})=>({
      text:text.trim(),time:Math.min(end,start+Math.max(0,timestamp[0]??0))
    })).filter(item=>item.text)
    if(text&&!chunks.length)chunks.push({text,time:start})
    yield {text,chunks,start,end,total}
  }
}
