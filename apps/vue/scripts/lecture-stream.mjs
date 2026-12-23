// Keep upstream metadata, reasoning and provider errors out of the browser.
export async function relayLecture(body,res){
  res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store','X-Accel-Buffering':'no'})
  const emit=data=>res.write(JSON.stringify(data)+'\n')
  emit({ready:true})
  let buffer='',cost,stop='',size=0
  const decode=new TextDecoder()
  function event(line){
    if(!line.startsWith('data:'))return
    const raw=line.slice(5).trim()
    if(!raw||raw==='[DONE]')return
    const data=JSON.parse(raw),choice=data.choices?.[0]
    if(data.error||choice?.error)throw Error()
    if(Number.isFinite(data.usage?.cost))cost=data.usage.cost
    if(choice?.finish_reason)stop=choice.finish_reason
    const delta=choice?.delta?.content
    if(typeof delta==='string'&&delta){
      size+=delta.length
      if(size>100000)throw Error()
      emit({delta})
    }
  }
  try{
    for await(const chunk of body){
      buffer+=decode.decode(chunk,{stream:true})
      const lines=buffer.split('\n')
      buffer=lines.pop()
      if(buffer.length>200000)throw Error()
      for(const line of lines)event(line)
    }
    event(buffer+decode.decode())
    if(stop==='stop'&&size)emit({done:true,cost})
    else emit({error:stop==='length'?422:502})
  }catch{if(!res.destroyed)emit({error:502})}
  res.end()
}
