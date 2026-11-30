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
  function makeVariation(profile, index) {
    const amount = (profile.roughness ?? 25) / 100;
    const seed = profile.seed ?? 0;
    const noise = channel => random(seed,index,channel)*2-1;
    // At high roughness an occasional stroke wanders considerably farther.
    const uneven = random(seed,index,6) < .11*amount**2;
    const strength = amount * (uneven ? 2.1 : .75);
    const scale = (profile.size ?? 100)/100;
    const sx = scale*(1 + strength*.15*noise(7));
    const sy = scale*(1 + strength*.13*noise(4));
    const lean = (profile.slant ?? 5) + strength*13*noise(8);
    const shear = -Math.tan(lean*Math.PI/180)*sy;
    const dy = amount*2.5*Math.sin(index*.29 + (seed%37)) + strength*3.1*noise(3);
    const gap = scale*Math.max(-1,(profile.spacing ?? 20)/5 + strength*4.8*noise(2));
    const phaseX = noise(10)*Math.PI, phaseY = noise(11)*Math.PI;
    const bend = (x,y) => [
      x + strength*1.9*Math.sin(y/9+phaseX)*Math.cos(x/20+phaseY),
      y + strength*1.6*Math.sin(x/8+phaseY)*Math.cos(y/19+phaseX),
    ];
    function path(d) {
      if (!amount) return d;
      return segments(d).map(({kind,points}) => kind+points.map(([x,y]) =>
        bend(x,y).map(n=>Number(n.toFixed(2))).join(' ')
      ).join(' ')).join(' ');
    }
    function anchor([x,y,u,v], left, baseline) {
      const [a,b] = bend(x,y);
      const [c,d] = bend(x+u*.1,y+v*.1);
      const vx = (c-a)*sx + (d-b)*shear, vy=(d-b)*sy;
      const norm = Math.hypot(vx,vy) || 1;
      return [left+a*sx+b*shear,baseline+dy+b*sy,vx/norm,vy/norm];
    }
    return {sx,sy,shear,dy,gap,path,anchor};
  }
  window.PocherkVariation = {random, makeVariation};
})();
