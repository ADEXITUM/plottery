import type {PlotterStatus} from './protocol'

// Go hashes the UTF-8 bytes of the request, including field order and whitespace.
export async function jobDigest(raw:string) {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))
  return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
}

// A requested snapshot and a pushed event can cross on the worker channel.
export function isCurrentStatus(last:PlotterStatus|undefined,next:PlotterStatus) {
  if(!last||next.run>last.run)return true
  if(next.run<last.run||(!last.busy&&next.busy))return false
  if(last.phase==='stopping'&&next.busy&&next.phase!=='stopping')return false
  if(last.phase==='error'&&!last.port&&next.port)return false
  if(last.spread?.leftParked&&(!next.spread?.leftParked||next.page<last.page))return false
  const nextSide=next.spread?.leftParked&&next.page===next.spread.leftPage+1&&last.page!==next.page
  if(!nextSide&&next.busy&&next.phase==='print'){
    if(next.sent<last.sent||next.acceptedMoves<last.acceptedMoves)return false
    if(last.returning&&!next.returning)return false
  }
  return true
}
