import {assetUrl,loadModule,modelFiles} from './models.js'

let model,TextStreamer
const threads=self.crossOriginIsolated&&typeof SharedArrayBuffer!=='undefined'
  ?Math.min(4,Math.max(1,Math.floor((navigator.hardwareConcurrency||2)/2))):1
async function init(){
  const api=await loadModule('transformers.min.js')
  TextStreamer=api.TextStreamer
  const {env}=api
  env.allowRemoteModels=false
  env.allowLocalModels=true
  env.localModelPath=new URL('./models/',import.meta.url).href
  env.useBrowserCache=false
  env.useCustomCache=true
  env.customCache=await modelFiles('qwen')
  const wasm=env.backends.onnx.wasm
  wasm.numThreads=threads
  wasm.proxy=false
  const mjs=await assetUrl('ort-wasm-simd-threaded.jsep.mjs')
  const binary=await assetUrl('ort-wasm-simd-threaded.jsep.wasm')
  wasm.wasmPaths={mjs,wasm:binary}
  try{
    return await api.pipeline('text-generation','onnx-community/Qwen3-0.6B-ONNX',{
      device:'wasm',dtype:'q8',local_files_only:true,
    })
  }finally{URL.revokeObjectURL(mjs);URL.revokeObjectURL(binary)}
}
self.onmessage=async({data:{text,system,ping}})=>{
  if(ping){self.postMessage({phase:'ready'});return}
  try{
    if(!model)self.postMessage({phase:'loading'})
    model??=await init()
    const messages=[{role:'system',content:system},{role:'user',content:text}]
    const prompt=model.tokenizer.apply_chat_template(messages,{tokenize:false,add_generation_prompt:true,enable_thinking:false})
    let tokens=0
    self.postMessage({phase:'running',threads,tokens})
    const streamer=new TextStreamer(model.tokenizer,{
      skip_prompt:true,skip_special_tokens:true,
      callback_function:delta=>self.postMessage({phase:'partial',delta}),
      token_callback_function:()=>self.postMessage({phase:'running',threads,tokens:++tokens}),
    })
    const result=await model(prompt,{max_new_tokens:320,do_sample:false,return_full_text:false,streamer})
    const output=result[0].generated_text.trim()
    self.postMessage({phase:'done',text:output,tokens,truncated:tokens>=320})
  }catch(e){self.postMessage({phase:'error',error:String(e?.message||e).slice(0,260)})}
}
