import type {PenPoint} from './model'
import type {CropRect,ImageMode,ImageRegion} from '../editor/image/photo'
import type {RouteMode} from '../editor/image/process'
import type {Preset} from '../editor/image/suggest'

export type Frame=CropRect & {id:number;kind:'label'|'exclude'}
export interface ImageSelection {crop?:CropRect;points:PenPoint[];closed:boolean;frames:Frame[]}
export interface ImageRecipe {
  version:1
  width:number
  height:number
  selection:ImageSelection
  tool:ImageRegion['kind']
  mode:ImageMode
  preset?:Preset
  threshold:number
  details:number
  clean:boolean
  shade:boolean
  invert:boolean
  fast:boolean
  detail:boolean
  smooth:boolean
  gap:number
  labelLevel:number
  strategy:RouteMode
}

// Treat optional metadata in imported archives and individual documents as
// untrusted. Only restore boxes on the exact same decoded coordinate grid.
export function validRecipe(r:ImageRecipe,width:number,height:number){
  if(r?.version!==1||r.width!==width||r.height!==height||!r.selection)return false
  const {frames,crop,points,closed}=r.selection
  const int=(v:number,min:number,max:number)=>Number.isInteger(v)&&v>=min&&v<=max
  const rect=(b:CropRect)=>b&&int(b.x,0,width)&&int(b.y,0,height)&&int(b.width,1,width-b.x)&&int(b.height,1,height-b.y)
  const ids=new Set<number>()
  if(!Array.isArray(frames)||frames.length>200)return false
  for(const f of frames){
    if(!rect(f)||!['label','exclude'].includes(f.kind)||!int(f.id,1,1e9)||ids.has(f.id))return false
    ids.add(f.id)
  }
  return (!crop||rect(crop))&&(r.tool!=='crop'||!!crop)&&
    Array.isArray(points)&&points.length<=200&&points.every(p=>Array.isArray(p)&&p.length===2&&
      Number.isFinite(p[0])&&p[0]>=0&&p[0]<=width&&Number.isFinite(p[1])&&p[1]>=0&&p[1]<=height)&&
    (r.tool!=='outline'||(closed&&points.length>=3))&&(r.mode!=='silhouette'||r.tool==='outline')&&
    ['all','crop','outline'].includes(r.tool)&&['ink','edges','silhouette'].includes(r.mode)&&
    ['nearby','groups','single'].includes(r.strategy)&&
    (r.preset===undefined||['ink','labels','edges','groups'].includes(r.preset))&&
    int(r.threshold,0,254)&&int(r.details,0,100)&&int(r.gap,0,16)&&int(r.labelLevel,-45,45)&&
    [closed,r.clean,r.shade,r.invert,r.fast,r.detail,r.smooth].every(v=>typeof v==='boolean')
}
