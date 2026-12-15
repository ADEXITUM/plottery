import {assetUrl,loadModule,modelFiles} from './models.js'
let model,Streamer
async function init(size){
  const {pipeline,env,WhisperTextStreamer}=await loadModule('transformers.min.js')
  Streamer=WhisperTextStreamer
  env.allowRemoteModels=false
  env.allowLocalModels=true
  env.localModelPath=new URL('./models/',import.meta.url).href
  env.useBrowserCache=false
  env.useCustomCache=true
  env.customCache=await modelFiles(size)
  const wasm=env.backends.onnx.wasm
  wasm.numThreads=1
  wasm.proxy=false
  const mjs=await assetUrl('ort-wasm-simd-threaded.jsep.mjs')
  const binary=await assetUrl('ort-wasm-simd-threaded.jsep.wasm')
  wasm.wasmPaths={mjs,wasm:binary}
  try{
    return await pipeline('automatic-speech-recognition','onnx-community/whisper-'+size,{device:'wasm',dtype:'q8',local_files_only:true})
  }finally{URL.revokeObjectURL(mjs);URL.revokeObjectURL(binary)}
}
self.onmessage=async({data:{size,pcm}})=>{
  try{
    if(!model)self.postMessage({phase:'loading'})
    model??=await init(size)
    let tokens=0
    self.postMessage({phase:'running',tokens})
    const streamer=new Streamer(model.tokenizer,{
      skip_prompt:true,callback_function:()=>{},
      token_callback_function:()=>self.postMessage({phase:'running',tokens:++tokens}),
      on_chunk_end:seconds=>self.postMessage({phase:'running',seconds,tokens})
    })
    const result=await model(pcm,{language:'russian',task:'transcribe',return_timestamps:true,streamer})
    self.postMessage({text:result.text,chunks:result.chunks})
  }catch(e){console.error(e.message);self.postMessage({error:true})}
}
