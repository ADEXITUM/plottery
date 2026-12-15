import {pipeline,env} from './transformers.min.js'
env.allowRemoteModels=false
env.allowLocalModels=true
env.localModelPath='/speech/'
env.useBrowserCache=false
const wasm=env.backends.onnx.wasm
wasm.numThreads=1
wasm.proxy=false
wasm.wasmPaths=new URL('./',location.href).href
let model
self.onmessage=async({data})=>{
  try{
    const start=performance.now()
    model??=await pipeline('automatic-speech-recognition','onnx-community/whisper-base',{device:'wasm',dtype:'q8',local_files_only:true})
    const loaded=performance.now()
    self.postMessage({running:true})
    const result=await model(data,{language:'russian',task:'transcribe',return_timestamps:true})
    self.postMessage({text:result.text,chunks:result.chunks,load:loaded-start,elapsed:performance.now()-loaded})
  }catch(e){console.error(e.message);self.postMessage({error:true})}
}
