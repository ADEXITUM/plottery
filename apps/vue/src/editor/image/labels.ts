import type {PenPoint} from '../../data/model'
import type {CropRect,PreparedPhoto} from './photo'
import {initialThreshold,traceImage,type GrayImage} from './trace.ts'

export interface LabelRegion extends CropRect {image:GrayImage}

// A box is a separate high-resolution pass, including dots and short branches.
// Return to preview coordinates before the common stroke/vertex budget.
export function traceLabels(base:PreparedPhoto,boxes:LabelRegion[],invert:boolean,adjustment:number){
  const preserve=new Uint8Array(base.gray.length),labelLines:PenPoint[][]=[]
  for(const {x,y,width,height,image} of boxes){
    const sx=width/image.width,sy=height/image.height
    const gray=invert?image.gray.map(g=>255-g):image.gray.slice()
    // Label boxes use source coordinates translated into the crop. A partial
    // overlap must never wrap a negative column onto the preceding row.
    if(x>=base.width||y>=base.height||x+width<=0||y+height<=0)continue
    // Resampling thin diagonals leaves grey pixels bridging the two stems of
    // letters like И. A small bias keeps them below the threshold by default.
    const cut=Math.max(1,Math.min(245,initialThreshold(gray)+15+adjustment))
    let ink=0
    for(let i=0;i<gray.length;i++){
      const col=x+Math.floor(i%image.width*sx),row=y+Math.floor(Math.floor(i/image.width)*sy)
      const index=row*base.width+col
      if(col<0||row<0||col>=base.width||row>=base.height||preserve[index]||
        (base.visible&&!base.visible[index]))gray[i]=255
      if(gray[i]<=cut)ink++
    }
    // A tight box around a solid dot has no local contrast. Keep the
    // underlying pixels protected when a separate pass is not possible.
    const separate=ink>0&&ink<=gray.length*.78
    if(separate){
      const {drawing,offset,omitted}=traceImage({...image,gray},{clean:false,threshold:cut,simplifyDense:true,detail:true})
      if(omitted)throw Error('В рамке подписи слишком много линий. Выделите буквы точнее.')
      for(const line of drawing.strokes){
        labelLines.push(line.map(([u,v]):PenPoint=>[
          x+(u+offset[0]+.5)*sx-.5,y+(v+offset[1]+.5)*sy-.5,
        ]))
      }
    }
    for(let row=Math.max(0,y);row<Math.min(y+height,base.height);row++){
      const start=row*base.width+Math.max(0,x),end=row*base.width+Math.min(x+width,base.width)
      preserve.fill(1,start,end)
      if(separate)base.gray.fill(255,start,end)
    }
  }
  return {preserve,labelLines}
}

// Clip the connector to the expanded label rectangle. Both endpoints can be
// outside a box even when a diagonal bridge would cross the text.
export function crossesBox([x,y]:PenPoint,[u,v]:PenPoint,box:CropRect){
  let low=0,high=1
  function clip(a:number,d:number,min:number,max:number){
    if(!d)return a>=min&&a<=max
    const t=(min-a)/d,s=(max-a)/d
    low=Math.max(low,Math.min(t,s));high=Math.min(high,Math.max(t,s))
    return low<=high
  }
  return clip(x,u-x,box.x-1,box.x+box.width+1)&&clip(y,v-y,box.y-1,box.y+box.height+1)
}
