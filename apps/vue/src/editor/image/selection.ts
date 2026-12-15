import {computed,onMounted,onBeforeUnmount,ref,shallowRef,watch,type ShallowRef} from 'vue'
import type {PenPoint} from '../../data/model'
import type {Frame,ImageSelection as Selection} from '../../data/image-recipe'
import {cropBetween,type CropRect,type ImageMode,type ImageRegion} from './photo'
import type {GrayImage} from './trace'
import {penPath} from '../../rendering/sketch'

type Instrument='area'|'label'|'exclude'
type Snapshot={selection:Selection;tool:ImageRegion['kind'];mode:ImageMode}
const empty=():Selection=>({points:[],closed:false,frames:[]})
const clamp=(v:number,limit:number)=>Math.max(0,Math.min(v,limit))

export function useImageSelection(source:ShallowRef<{image:GrayImage}|undefined>,original:ShallowRef<SVGSVGElement|undefined>){
  const mode=ref<ImageMode>('ink'),tool=ref<ImageRegion['kind']>('all'),instrument=ref<Instrument>('area')
  const state=shallowRef(empty()),past=shallowRef<Snapshot[]>([])
  const draft=shallowRef<CropRect>(),active=ref<number>()
  let serial=0
  const points=computed(()=>state.value.points),closed=computed(()=>state.value.closed)
  const frames=computed(()=>mode.value==='silhouette'?[]:state.value.frames)
  const region=computed<ImageRegion>(()=>{
    if(tool.value==='crop'&&state.value.crop)return {kind:'crop',rect:state.value.crop}
    if(tool.value==='outline'&&closed.value)return {kind:'outline',points:points.value}
    return {kind:'all'}
  })
  const mask=computed(()=>{
    if(!source.value)return ''
    const {width,height}=source.value.image,outer=`M0 0H${width}V${height}H0Z`
    if(tool.value==='crop'){
      const rect=(instrument.value==='area'&&draft.value)||state.value.crop
      if(rect)return outer+`M${rect.x} ${rect.y}h${rect.width}v${rect.height}h${-rect.width}Z`
    }
    return tool.value==='outline'&&closed.value?outer+penPath(points.value)+'Z':''
  })
  const zoom=ref(1),left=ref(0),top=ref(0)
  const view=computed(()=>[left.value,top.value,(source.value?.image.width??1)/zoom.value,(source.value?.image.height??1)/zoom.value])
  function panTo(x:number,y:number){
    const image=source.value?.image
    if(!image)return
    left.value=clamp(x,image.width-view.value[2]);top.value=clamp(y,image.height-view.value[3])
  }
  function magnify(value:number,pivot?:PenPoint){
    const [x,y,w,h]=view.value,[px,py]=pivot??[x+w/2,y+h/2],prev=zoom.value
    zoom.value=Math.min(12,Math.max(1,value))
    panTo(px-(px-x)*prev/zoom.value,py-(py-y)*prev/zoom.value)
    if(zoom.value===1){
      active.value=undefined
    }
  }
  function focus(frame:Frame){
    const image=source.value?.image
    if(!image)return
    if(active.value===frame.id&&zoom.value>1){active.value=undefined;magnify(1);return}
    active.value=frame.id
    magnify(Math.max(1,Math.min(image.width/frame.width,image.height/frame.height)*.68))
    panTo(frame.x+(frame.width-view.value[2])/2,frame.y+(frame.height-view.value[3])/2)
  }
  let anchor:{id:number;point:PenPoint;pan?:number[]}|undefined
  function cancel(){anchor=undefined;draft.value=undefined}
  function edit(change:Partial<Selection>){
    past.value=[...past.value.slice(-79),snapshot()]
    state.value={...state.value,...change}
  }
  function snapshot():Snapshot{
    return {selection:state.value,tool:tool.value,mode:mode.value}
  }
  function restore(saved:Snapshot){
    cancel();past.value=[]
    state.value=saved.selection
    serial=Math.max(0,...saved.selection.frames.map(f=>f.id))
    setMode(saved.mode);setTool(saved.tool)
  }
  function undo(){
    cancel()
    const previous=past.value.at(-1)
    if(!previous)return
    const prior=previous.selection
    if(prior.frames===state.value.frames){
      if(previous.tool!=='outline'&&mode.value==='silhouette')mode.value=previous.mode
      setTool(previous.tool)
    }else if(mode.value==='silhouette')setMode(previous.mode)
    state.value=prior;past.value=past.value.slice(0,-1);active.value=undefined
  }
  function shortcut(e:KeyboardEvent){
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey&&e.code==='KeyZ'){
      e.preventDefault();e.stopPropagation()
      if(!e.repeat)undo()
    }
  }
  function remove(id:number){
    if(active.value===id){active.value=undefined;magnify(1)}
    edit({frames:state.value.frames.filter(f=>f.id!==id)})
  }
  function setTool(kind:ImageRegion['kind']){
    cancel();tool.value=kind;instrument.value='area'
    if(mode.value==='silhouette'&&kind!=='outline')mode.value='ink'
  }
  function setMode(value:ImageMode){
    cancel();mode.value=value;instrument.value='area'
    if(value==='silhouette')setTool('outline')
  }
  function selectInstrument(kind:Instrument){
    cancel();instrument.value=instrument.value===kind?'area':kind
  }
  function point(e:MouseEvent,limit=false):PenPoint|undefined{
    const transform=original.value?.getScreenCTM(),image=source.value?.image
    if(!transform||!image)return
    const {x,y}=new DOMPoint(e.clientX,e.clientY).matrixTransform(transform.inverse())
    if(!limit&&(x<0||x>image.width||y<0||y>image.height))return
    return [clamp(x,image.width),clamp(y,image.height)]
  }
  function wheel(e:WheelEvent){
    if(anchor)return
    magnify(zoom.value*(e.deltaY<0?1.25:.8),point(e,true))
  }
  const space=ref(false)
  const canPan=computed(()=>zoom.value>1&&(space.value||instrument.value==='area'&&
    (tool.value==='all'||tool.value==='outline'&&closed.value)))
  function key(e:KeyboardEvent){
    if(e.code!=='Space')return
    if(e.type==='keyup'){space.value=false;return}
    if(zoom.value>1&&original.value?.matches(':hover')&&!document.querySelector('.photo-dialog dialog[open]')){
      e.preventDefault();space.value=true
    }
  }
  function resetPan(){space.value=false}
  onMounted(()=>{
    window.addEventListener('keydown',key)
    window.addEventListener('keyup',key)
    window.addEventListener('blur',resetPan)
  })
  onBeforeUnmount(()=>{
    window.removeEventListener('keydown',key)
    window.removeEventListener('keyup',key)
    window.removeEventListener('blur',resetPan)
  })
  function start(e:PointerEvent){
    if(!e.isPrimary||anchor||e.button>1)return
    const pan=canPan.value||zoom.value>1&&e.button===1
    if(!pan&&e.button!==0)return
    const p=point(e,pan)
    if(!p)return
    const scale=original.value!.getScreenCTM()!.a
    if(pan||instrument.value==='label'||instrument.value==='exclude'||tool.value==='crop'){
      original.value!.setPointerCapture(e.pointerId)
      anchor={id:e.pointerId,point:p,pan:pan?[e.clientX,e.clientY,left.value,top.value,scale]:undefined}
      return
    }
    if(tool.value!=='outline'||closed.value)return
    const first=points.value[0]
    if(first&&points.value.length>=3&&Math.hypot(first[0]-p[0],first[1]-p[1])*scale<10)edit({closed:true})
    else if(points.value.length<200)edit({points:[...points.value,p]})
  }
  function move(e:PointerEvent){
    if(anchor?.id!==e.pointerId)return
    if(anchor.pan){
      const [x,y,l,t,scale]=anchor.pan
      panTo(l+(x-e.clientX)/scale,t+(y-e.clientY)/scale)
    }else{
      const p=point(e,true)
      if(p)draft.value=cropBetween(anchor.point,p)
    }
  }
  function finish(e:PointerEvent){
    if(anchor?.id!==e.pointerId)return
    move(e)
    const rect=draft.value,kind=instrument.value
    if(rect&&rect.width>=2&&rect.height>=2){
      const x=Math.floor(rect.x),y=Math.floor(rect.y)
      const box={x,y,width:Math.ceil(rect.x+rect.width)-x,height:Math.ceil(rect.y+rect.height)-y}
      if(kind==='label'||kind==='exclude'){
        const frame:Frame={...box,kind,id:++serial}
        edit({frames:[...state.value.frames,frame]})
      }else if(kind==='area')edit({crop:box})
    }
    cancel()
  }
  watch(source,()=>{
    cancel();state.value=empty();past.value=[];serial=0;active.value=undefined
    mode.value='ink';setTool('all');zoom.value=1;left.value=top.value=0
  },{flush:'sync'})
  return {tool,mode,region,instrument,points,closed,draft,frames,active,mask,zoom,view,snapshot,restore,
    magnify,focus,wheel,setMode,setTool,selectInstrument,undo,shortcut,remove,edit,
    start,move,finish,cancel,canPan,canUndo:computed(()=>!!past.value.length)}
}
