import './generated/wasm_exec.js'
import url from './generated/plotter.wasm?url'

async function start(){
  const go=new globalThis.Go()
  const response=await fetch(url)
  if(!response.ok)throw Error('Не удалось загрузить модуль печати')
  const {instance}=await WebAssembly.instantiate(await response.arrayBuffer(),go.importObject)
  await go.run(instance)
  throw Error('Модуль печати остановился')
}
start().catch(error=>postMessage({fatal:String(error)}))
