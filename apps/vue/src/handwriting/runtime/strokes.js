(() => {
  'use strict';
  function valid(strokes) {
    return Array.isArray(strokes) && strokes.length>0 && strokes.length<=64 &&
      strokes.every(line=>Array.isArray(line) && line.length>0 && line.length<=768 &&
        line.every(p=>Array.isArray(p) && p.length===2 && p.every(Number.isFinite) &&
          p[0]>=0 && p[0]<=78 && p[1]>=-44 && p[1]<=16));
  }
  // The editor keeps pen-down samples in order. Preserve lifts and taps when
  // turning them into independent centerline paths for rendering and export.
  function path(line, left=0) {
    const coords=([x,y])=>(x-left).toFixed(2)+' '+y.toFixed(2);
    let d='M'+coords(line[0]);
    if (line.length===1) return d+'l0 .12';
    for(let i=1;i<line.length-1;i++) {
      const p=line[i], q=line[i+1];
      d+='Q'+coords(p)+' '+coords([(p[0]+q[0])/2,(p[1]+q[1])/2]);
    }
    return d+'L'+coords(line.at(-1));
  }
  function glyph(strokes) {
    let left=Infinity,right=-Infinity;
    for(const line of strokes) for(const [x] of line){left=Math.min(left,x);right=Math.max(right,x);}
    return {w:Math.max(3,right-left+2),strokes:strokes.map(line=>path(line,left-1))};
  }
  function compile(letters,connected) {
    const glyphs=Object.create(null);
    const enabled=new Set(Array.isArray(connected)?connected:[]);
    for(const [char,strokes] of Object.entries(letters || {})) {
      if(Array.from(char).length!==1||!valid(strokes))continue;
      const g=glyphs[char]=glyph(strokes);
      if(!enabled.has(char)||!/^\p{L}$/u.test(char)||strokes[0].length<3)continue;
      // Only join the main stroke, never a dot, crossbar or interior endpoint.
      const left=Math.min(...strokes.flat().map(p=>p[0]));
      const port=([x,y])=>[+(x-left+1).toFixed(2),+y.toFixed(2)];
      const a=port(strokes[0][0]),b=port(strokes[0].at(-1));
      if(a[0]<=g.w*.36&&a[1]>=-19&&a[1]<=3)g.entry=a;
      if(b[0]>=g.w*.64&&b[1]>=-19&&b[1]<=3)g.exit=b;
    }
    return glyphs;
  }
  window.PocherkStrokes={valid,path,glyph,compile};
})();
