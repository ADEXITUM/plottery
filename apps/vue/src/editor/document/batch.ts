import {readFile} from './reader'
import {fingerprint,saveCopy} from './shelf'
import {readWhole,type Material} from './whole'

// Keep only one PDF worker or decompressed DOCX in memory at a time.
export async function readBatch(files:File[],signal:AbortSignal,progress:(message:string)=>void){
  const notices:string[]=[],texts:string[]=[]
  const result:Material={name:files[0].name,text:'',sources:[],images:[],skipped:[],extra:0}
  for(const [i,file] of files.entries()){
    const label=(i+1)+' из '+files.length+' · '+file.name
    progress(label)
    try{
      signal.throwIfAborted()
      const bytes=await file.arrayBuffer()
      const id=crypto.subtle?await fingerprint(bytes):undefined
      signal.throwIfAborted()
      const reader=await readFile(file.name,bytes)
      try{
        const part=await readWhole(reader,file.name,id,signal,
          (page,count)=>progress(label+' · стр. '+page+' из '+count),[],true)
        texts.push(part.text)
        result.sources.push(...part.sources)
        if(part.skipped.length)notices.push(file.name+' — нет текста на стр. '+part.skipped.join(', ')+'.')
        try{
          if(!id)throw Error()
          await saveCopy({id,name:file.name,count:reader.count,updated:Date.now()},file)
        }catch{notices.push(file.name+' — не удалось сохранить локальную копию.')}
      }finally{reader.close()}
    }catch(e){
      signal.throwIfAborted()
      throw Error(label+'. '+(e as Error).message)
    }
  }
  signal.throwIfAborted()
  result.text=texts.join('\n')
  return {result,texts,notice:notices.join(' ')}
}
