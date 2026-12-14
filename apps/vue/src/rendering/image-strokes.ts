import type {PenPoint} from '../data/model'

type Segment={a:number;b:number;line?:PenPoint[]}
type Step={edge:Segment;from:number}

export function strokeLength(line:PenPoint[]) {
  let length=0
  for(let i=1;i<line.length;i++)length+=Math.hypot(line[i][0]-line[i-1][0],line[i][1]-line[i-1][1])
  return length
}

const cachedRoutes=new WeakMap<PenPoint[][],PenPoint[][]>()

// Split each endpoint graph into Euler trails. The temporary hub marks pen
// lifts between odd endpoints, so no line is drawn across an actual gap.
export function routeImageStrokes(lines:PenPoint[][]):PenPoint[][] {
  const cached=cachedRoutes.get(lines)
  if(cached)return cached
  if(lines.length<2||lines.length>1200)return lines
  const trails=connectedTrails(lines)
  // Choose the nearest available end at every pen lift. Reverse only entire
  // trails, preserving their geometry and the rules for other document blocks.
  let head:PenPoint=[0,0]
  const route:PenPoint[][]=[]
  const distance=([x,y]:PenPoint)=>(x-head[0])**2+(y-head[1])**2
  while(trails.length){
    let at=0,flip=false,best=Infinity
    for(const [i,line] of trails.entries()){
      const start=distance(line[0]),end=distance(line[line.length-1])
      const next=Math.min(start,end)
      if(next<best){at=i;flip=end<start;best=next}
    }
    const [line]=trails.splice(at,1)
    const forward=flip?line.slice().reverse():line
    route.push(forward);head=forward[forward.length-1]
  }
  cachedRoutes.set(lines,route)
  cachedRoutes.set(route,route)
  return route
}

// Optional visible connectors between consecutive trails of the nearest-end
// route. Bound the new trail length so a pause still reaches a lift soon.
type Blocked=(a:PenPoint,b:PenPoint)=>boolean
export function joinNearby(lines:PenPoint[][],gap:number,protectedLine:(line:PenPoint[])=>boolean=()=>false,
  blocked:Blocked=()=>false,maxLength=1600,bridges?:PenPoint[][]){
  if(!(gap>0))return lines
  const result:PenPoint[][]=[]
  let length=0,previousProtected=false
  for(const line of lines){
    const previous=result.at(-1),end=previous?.at(-1),start=line[0]
    const distance=end?Math.hypot(end[0]-start[0],end[1]-start[1]):Infinity
    const size=strokeLength(line),keep=protectedLine(line)
    if(previous&&!keep&&!previousProtected&&end&&distance<=gap&&length+distance+size<=maxLength&&!blocked(end,start)){
      bridges?.push([end,start])
      for(const point of line)previous.push(point)
      length+=distance+size
    }else{
      result.push(line.slice())
      length=size
    }
    previousProtected=keep
  }
  return result
}

// Exact connections first, before the dense-image budget discards short edges.
export function connectedTrails(lines:PenPoint[][]){
  const indices=new Map<string,number>(),adjacent:number[][]=[],segments:Segment[]=[]
  function vertex(p:PenPoint) {
    const key=p.join(','),index=indices.get(key)
    if(index!==undefined)return index
    const next=adjacent.length
    indices.set(key,next);adjacent.push([])
    return next
  }
  function add(a:number,b:number,line?:PenPoint[]) {
    const i=segments.length
    segments.push({a,b,line});adjacent[a].push(i);adjacent[b].push(i)
  }
  for(const line of lines)if(line.length>1)add(vertex(line[0]),vertex(line[line.length-1]),line)
  const hub=adjacent.length
  adjacent.push([])
  for(let i=0;i<hub;i++)if(adjacent[i].length%2)add(hub,i)
  const used=new Uint8Array(segments.length),trails:PenPoint[][]=[]
  function visit(start:number) {
    const stack:{vertex:number;via?:Step}[]=[{vertex:start}],walk:Step[]=[]
    while(stack.length) {
      const current=stack[stack.length-1],index=adjacent[current.vertex].pop()
      if(index===undefined) {
        const tail=stack.pop()!
        if(tail.via)walk.push(tail.via)
      } else if(!used[index]) {
        used[index]=1
        const edge=segments[index]
        stack.push({vertex:edge.a===current.vertex?edge.b:edge.a,via:{edge,from:current.vertex}})
      }
    }
    let trail:PenPoint[]=[]
    for(let i=walk.length-1;i>=0;i--){
      const {edge,from}=walk[i]
      if(!edge.line){
        if(trail.length)trails.push(trail)
        trail=[];continue
      }
      const points=edge.a===from?edge.line:edge.line.slice().reverse()
      for(let j=trail.length?1:0;j<points.length;j++)trail.push(points[j])
    }
    if(trail.length)trails.push(trail)
  }
  visit(hub)
  for(let i=0;i<hub;i++)if(adjacent[i].length)visit(i)

  return trails
}

// The nearest-end route can leave a dense area too early. Match short bridges
// across all open ends, joining two chains only if they are still disjoint.
export function groupStrokes(lines:PenPoint[][],protectedLine:(line:PenPoint[])=>boolean,blocked:Blocked,bridges?:PenPoint[][]) {
  const points=lines.flatMap(line=>[line[0],line.at(-1)!])
  const links=new Int32Array(points.length).fill(-1)
  const parent=lines.map((_,i)=>i),lengths=lines.map(strokeLength)
  function root(i:number){
    while(parent[i]!==i){parent[i]=parent[parent[i]];i=parent[i]}
    return i
  }
  const cells=new Map<number,number[]>(),radius=26
  const edges:{a:number;b:number;distance:number}[]=[]
  const excluded=lines.map(protectedLine)
  for(const [a,[x,y]] of points.entries()){
    if(excluded[a>>1])continue
    const col=Math.floor(x/radius),row=Math.floor(y/radius)
    const nearby:typeof edges=[]
    for(let j=row-1;j<=row+1;j++)for(let i=col-1;i<=col+1;i++){
      for(const b of cells.get(j*1024+i)??[]){
        if((a>>1)===(b>>1))continue
        const distance=Math.hypot(points[b][0]-x,points[b][1]-y)
        if(distance<=radius)nearby.push({a,b,distance})
      }
    }
    const key=row*1024+col,cell=cells.get(key)??[]
    cell.push(a);cells.set(key,cell)
    edges.push(...nearby.sort((u,v)=>u.distance-v.distance).slice(0,12))
  }
  const density=new Uint16Array(points.length)
  for(const {a,b} of edges){density[a]++;density[b]++}
  for(const {a,b,distance} of edges.sort((u,v)=>u.distance-v.distance)){
    if(links[a]>=0||links[b]>=0)continue
    // Avoid isolated pairs of small marks and unsupported jumps in white space.
    if(distance>4&&Math.min(density[a],density[b])<(distance>16?4:2))continue
    const p=root(a>>1),q=root(b>>1)
    if(p===q||lengths[p]+lengths[q]+distance>3200||blocked(points[a],points[b]))continue
    links[a]=b;links[b]=a
    bridges?.push([points[a],points[b]])
    parent[q]=p;lengths[p]+=lengths[q]+distance
  }
  const seen=new Set<number>(),result:PenPoint[][]=[]
  for(let start=0;start<links.length;start++){
    if(links[start]>=0||seen.has(start>>1))continue
    const trail:PenPoint[]=[]
    for(let end=start;end>=0;end=links[end^1]){
      const i=end>>1
      seen.add(i)
      const line=lines[i]
      for(let j=0;j<line.length;j++)trail.push(line[end%2?line.length-1-j:j])
    }
    result.push(trail)
  }
  return routeImageStrokes(result)
}
