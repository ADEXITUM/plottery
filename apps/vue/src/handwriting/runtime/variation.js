(() => {
  'use strict';
  const segmentsByPath = new Map();
  const parameters = {M:2,L:2,H:1,V:1,Q:4,T:2,C:6,S:4,Z:0};

  // Absolute Bézier points can be bent together even when the source uses
  // relative coordinates, horizontal lines or implicit repeated commands.
  function segments(path) {
    if (segmentsByPath.has(path)) return segmentsByPath.get(path);
    const tokens = path.match(/[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g);
    const result = [];
    let x=0, y=0, startX=0, startY=0, command, last;
    for (let i=0; i<tokens.length;) {
      if (/^[a-z]$/i.test(tokens[i])) command=tokens[i++];
      let kind = command.toUpperCase();
      const count = parameters[kind];
      if (count === undefined || i + count > tokens.length) throw new Error('Неверная кривая: ' + path);
      const values = tokens.slice(i,i+count).map(Number);
      i += count;
      const relative = command !== kind;
      let points = [];
      if (kind === 'Z') {x=startX; y=startY;}
      else if (kind === 'H') {points = [[values[0] + (relative ? x : 0), y]]; kind='L';}
      else if (kind === 'V') {points = [[x, values[0] + (relative ? y : 0)]]; kind='L';}
      else {
        for (let j=0; j<count; j+=2) points.push([values[j]+(relative?x:0),values[j+1]+(relative?y:0)]);
        if (kind === 'T' || kind === 'S') {
          kind = kind === 'T' ? 'Q' : 'C';
          const previous = last?.kind === kind ? last.points.at(-2) : [x,y];
          points.unshift([2*x-previous[0],2*y-previous[1]]);
        }
      }
      if (points.length) [x,y]=points.at(-1);
      if (kind === 'M') {startX=x; startY=y; command=relative?'l':'L';}
      last = {kind,points}; result.push(last);
    }
    segmentsByPath.set(path,result);
    return result;
  }
  function random(seed, index, channel) {
    let n = Math.imul(index+91,0x45d9f3b) ^ Math.imul(channel+19,0x27d4eb2d) ^ seed;
    n = Math.imul(n ^ (n >>> 16),0x45d9f3b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  // A short run shares a tempo and a baseline. Interpolate random knots by
  // source index so painting a single line never depends on the last page.
  function naturalVariation(profile,index,glyph,next,scale,width,amount,noise,incoming,outgoing) {
    const rhythm=Math.max(0,Math.min(100,profile.rhythm??55))/100;
    function drift(period,channel) {
      const pos=index/period,k=Math.floor(pos),t=pos-k;
      const at=i=>random(profile.seed??0,i,channel)*2-1;
      const start=at(k);
      return start+(at(k+1)-start)*t*t*(3-2*t);
    }
    // Slow changes along a passage share the same source indices across page breaks.
    const sustained=profile.connection&&profile.connection!=='balanced';
    const pace=sustained?drift(52,81):0;
    const tempo=drift(4,31)+.32*pace;
    const sx=scale*width*(1+rhythm*(.12*tempo+.07*noise(7)));
    const sy=scale*(1+rhythm*(.1*drift(5,32)+.045*noise(4)+.04*pace));
    const lean=(profile.slant??5)+rhythm*(6*drift(4,33)+2*noise(8)+2.4*pace);
    const dy=scale*rhythm*(2.7*drift(6,34)+.55*noise(3));
    const spacing=(profile.spacing??20)/5;
    const gap=scale*Math.min(1,width/.8)*Math.max(Math.min(spacing,.8),spacing+rhythm*(2*tempo+1.2*noise(2)));

    // Deform a smooth field, never individual samples. Repeated points stay
    // coincident, and the horizontal envelope pins the ends of a cursive form.
    const w=glyph?.w??20;
    const strength=amount*(2-amount);
    const waist=2.4*strength*Math.min(1,w/18);
    const phaseX=noise(10)*Math.PI,phaseY=noise(11)*Math.PI;
    const lowEntry=next==='л'||next==='м'||next==='я';
    const highEntry=next==='н'||next==='т'||next==='ш';
    const tail=glyph?.exit ? strength*(lowEntry?3:highEntry?-2:0) : 0;
    // Shape the approach inside each letter, not just the short free gap.
    // The same field acts on the outline, its tangent and collision edges.
    const flow=Math.min(1,amount*5);
    const liftIn=(incoming?.end??0)*flow, liftOut=(outgoing?.start??0)*flow;
    const shortenIn=(incoming?.shorten??0)*flow, shortenOut=(outgoing?.shorten??0)*flow;
    function bend(x,y) {
      const u=Math.max(0,Math.min(1,x/w));
      const entry=(1-u)**3,exit=u**3;
      const edge=liftIn*entry+liftOut*exit;
      const band=Math.max(0,1-Math.abs(y+5)/14);
      return [
        x+waist*4*u*(1-u)*Math.sin(y*.22+phaseX)+(shortenIn*entry-shortenOut*exit)*band,
        y+strength*(1.9*Math.sin(x*.23+phaseY)+.85*Math.cos(y*.2+phaseX))+tail*u**4+edge*band,
      ];
    }
    return {sx,sy,lean,dy,gap,bend};
  }
  function makeVariation(profile, index, glyph, next, incoming, outgoing) {
    const amount = (profile.roughness ?? 25) / 100;
    const seed = profile.seed ?? 0;
    const noise = channel => random(seed,index,channel)*2-1;
    const scale = (profile.size ?? 100)/100;
    const width = Number.isFinite(profile.width)&&profile.width>=45&&profile.width<=120 ? profile.width/100 : 1;
    const {sx,sy,lean,dy,gap,bend}=naturalVariation(profile,index,glyph,next,scale,width,amount,noise,incoming,outgoing);
    const shear = -Math.tan(lean*Math.PI/180)*sy;
    const point=([x,y])=>amount?bend(x,y).map(n=>Number(n.toFixed(2))):[x,y];
    function path(d) {
      if (!amount) return d;
      return segments(d).map(({kind,points}) => kind+points.map(p=>point(p).join(' ')).join(' ')).join(' ');
    }
    function anchor(port, left, baseline) {
      const [x,y]=port;
      // The stored direction is approximate. Use the rendered stroke's
      // endpoint and adjacent control, including SVG coordinate rounding.
      const main=segments(glyph.strokes[0]),entry=port===glyph.entry;
      const end=entry?main[0].points[0]:main.at(-1).points.at(-1);
      const handle=entry?main[1]?.points[0]:main.at(-1).points.at(-2)??main.at(-2)?.points.at(-1);
      if(!handle||end?.[0]!==x||end[1]!==y)return;
      const [a,b]=point(end),[c,d]=point(handle);
      const vx=(c-a)*sx+(d-b)*shear,vy=(d-b)*sy;
      const norm=(entry?1:-1)*Math.hypot(vx,vy);
      if(!norm)return;
      return [left+a*sx+b*shear,baseline+dy+b*sy,vx/norm,vy/norm];
    }
    // Flatten the same bent control points used by path(), in page coordinates.
    function edges(glyph,left,baseline) {
      const lines=[];
      for(const stroke of glyph.strokes) {
        let p,first;
        for(const {kind,points} of segments(stroke)) {
          const pts=points.map(p=>{
            const [a,b]=point(p);
            return [left+a*sx+b*shear,baseline+dy+b*sy];
          });
          if(kind==='M'){p=first=pts[0];continue;}
          if(kind==='Z')pts.push(first);
          p=flatten(lines,p,...pts);
        }
      }
      return lines;
    }
    return {sx,sy,shear,dy,gap,path,anchor,edges};
  }
  function flatten(lines,p,...controls) {
    const end=controls.at(-1),steps=controls.length===1?1:12;
    let last=p;
    for(let i=1;i<=steps;i++){
      const t=i/steps,s=1-t;
      const next=i===steps?end:[0,1].map(k=>controls.length===2
        ? s*s*p[k]+2*s*t*controls[0][k]+t*t*end[k]
        : s*s*s*p[k]+3*s*s*t*controls[0][k]+3*s*t*t*controls[1][k]+t*t*t*end[k]);
      lines.push([last,next]);last=next;
    }
    return end;
  }
  function subpaths(path) {
    const paths=[];
    for(const {kind,points} of segments(path)){
      if(kind==='M')paths.push('');
      paths[paths.length-1]+=kind+points.flat().join(' ');
    }
    return paths;
  }
  window.PocherkVariation = {random, makeVariation, flatten, subpaths, segments};
})();
