// Shared with the standalone trial. A completed write only acknowledges
// the browser stream. The Go reader still checks all controller replies.
const encode = text => new TextEncoder().encode(text)
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
export async function openSerial(c){
  await c.port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' })
  c.open = true
  await c.port.setSignals({ dataTerminalReady: false, requestToSend: false })
  await delay(1000)
  c.reader = c.port.readable.getReader()
  c.writer = c.port.writable.getWriter()
}

export async function writeSerial(c,text,fail){
  const timer=setTimeout(()=>fail('Нет ответа от USB при записи.'),1900)
  try{
    await c.writer.write(encode(text))
    if(!c.closed)c.worker.postMessage({kind:'sent',ok:true})
  }catch(err){
    if(!c.closed)fail('Ошибка записи USB. '+err.message)
  }finally{clearTimeout(timer)}
}

export async function readPort(c,fail) {
  try {
    while (!c.closed) {
      const { value, done } = await c.reader.read()
      if (done) throw Error('Порт закрылся.')
      if (!c.closed) c.worker.postMessage({ kind: 'bytes', bytes: value })
    }
  } catch (err) {
    if(!c.closed)fail('Потеряна связь по USB. ' + err.message)
  }
}

function hold(c) {
  if (c.moving && c.writer) return c.writer.write(encode('!')).catch(() => {})
}

export async function closeSerial(c){
  const cleanup = async () => {
    if(c.opening)await c.opening.catch(()=>{})
    await hold(c)
    await c.reader?.cancel().catch(() => {})
    c.reader?.releaseLock()
    c.writer?.releaseLock()
    if (c.open) await c.port.close()
  }
  return Promise.race([cleanup().then(() => true, () => false), delay(4000).then(() => false)])
}
