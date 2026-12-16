(() => {
  'use strict';
  const ns = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs = {}) {
    const el = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
    return el;
  }
  const library = { ...window.PocherkOther, ...window.PocherkPriority, ...window.PocherkLatin, ...window.PocherkSymbols };
  for (const collection of [window.PocherkRuAdditions, window.PocherkLatinDigitAdditions]) {
    for (const [char, extra] of Object.entries(collection)) library[char] = [...library[char], ...extra];
  }
  // Append only. Profiles and the node editor refer to a form by its index.
  const originalCount=Object.fromEntries(Object.entries(library).map(([c,forms])=>[c,forms.length]));
  for(const style of Object.values(window.PocherkStyles)){
    for(const [c,glyph] of Object.entries(style))library[c]=[...library[c],glyph];
  }
  const {extra,semi,quick,tall,latin,book,caps,upper}=window.PocherkStyles;
  const indices=style=>Object.fromEntries(Object.entries(style).map(([c,glyph])=>[c,library[c].indexOf(glyph)]));
  const styles={
    swift:indices({...extra,...quick,...latin}),
    mixed:indices({...semi,...book,...caps,...upper}),
    tall:indices({...tall,...latin,...caps,...upper}),
  };
  // Keep every historical index stable, including those used in the V4 study.
  const legacyCount=Object.fromEntries(Object.entries(library).map(([c,forms])=>[c,forms.length]));
  function cut(glyph,kind) {
    const {w}=glyph;
    const advance=Math.round(w*[.91,1.09,.85][kind]);
    const round=n=>Math.round(n*100)/100;
    function point([x,y]) {
      const t=x/w;
      const lift=Math.max(0,-y-19),tail=Math.max(0,y);
      // A high waist with long loops, a low broad bowl or an arched running hand.
      const height=kind===0?y-.48*lift+.36*tail-2*Math.sin(Math.PI*y/-20):
        kind===1?y*.92+.18*lift-.15*tail+2.2*Math.sin(Math.PI*y/-20):
        y-.23*lift-3*t*t+1.9*Math.sin(2*Math.PI*t);
      const bias=kind===0?-.17*y:kind===1?.13*y:-.3*y;
      return [round(t*advance+bias),round(height)];
    }
    function port([x,y,dx,dy]) {
      const [a,b]=point([x,y]),[u,v]=point([x+dx,y+dy]);
      return [a,b,round(u-a),round(v-b)];
    }
    function reshape(path) {
      let previous;
      return window.PocherkVariation.segments(path).map(({kind:op,points})=>{
        const p=points.map(point),end=p.at(-1);
        if(previous&&op==='L'&&kind===2){
          const [x,y]=previous,[a,b]=end;
          if(Math.hypot(x-a,y-b)>6){
            op='Q';p.unshift([round((x+a)/2+.14*(y-b)),round((y+b)/2+.14*(a-x))]);
          }
        }else if(previous&&p.length>1){
          // Pull the handles towards the chord for corners or out for full ovals.
          for(let i=0;i<p.length-1;i++)for(let j=0;j<2;j++){
            const mid=previous[j]+(end[j]-previous[j])*(i+1)/p.length;
            p[i][j]=round(mid+(p[i][j]-mid)*[.76,1.17,.95][kind]);
          }
        }
        previous=end;
        return op+p.flat().join(' ');
      }).join(' ');
    }
    return {w:advance,strokes:glyph.strokes.map(reshape),...(glyph.entry&&{entry:port(glyph.entry)}),...(glyph.exit&&{exit:port(glyph.exit)})};
  }
  for(const [c,forms] of Object.entries(library)){
    if(!/^[а-яёa-z]$/iu.test(c))continue;
    const sources=[styles.tall[c]??0,styles.mixed[c]??1,styles.swift[c]??0];
    library[c]=[...forms,...sources.map((index,k)=>cut(forms[index]??forms[0],k))];
  }
  // Extra pen paths come last: saved glyph IDs must continue to refer to the same stroke.
  const running=(w,d,...marks)=>({w,entry:[0,-4,.8,-.6],exit:[w,-5,.8,-.6],strokes:['M0 -4 '+d,...marks]});
  const alternates={
    'аa':running(20,'C4 -8 9 -22 16 -18 C9 -23 0 -8 5 -2 Q11 4 16 -17 Q10 8 20 -5'),
    'еe':running(17,'Q6 -10 10 -12 C21 -20 8 -24 5 -11 C2 0 9 4 17 -5'),
    'оo':running(20,'Q6 -9 11 -17 C20 -22 21 -5 11 -1 C0 3 3 -21 13 -19 Q20 -18 16 -11 Q13 -4 20 -5'),
    'сc':running(17,'Q4 -9 9 -16 C14 -23 21 -17 13 -13 C19 -27 3 -17 5 -5 Q7 5 17 -5'),
    'иu':running(23,'Q5 -8 9 -19 C8 -15 0 4 10 -1 Q17 -5 20 -19 L16 -4 Q16 3 23 -5'),
    'тm':running(33,'L9 -19 L4 0 Q13 -23 17 -18 L13 -1 Q23 -24 26 -17 C27 -12 19 8 33 -5'),
    'пn':running(23,'Q7 -13 9 -21 L4 0 C9 -8 21 -31 18 -12 Q12 7 23 -5'),
    'рp':running(21,'Q6 -10 10 -18 L2 15 C4 3 10 -23 16 -18 C23 -13 15 5 8 -2 Q12 2 21 -5'),
    'л':running(22,'C4 -2 5 3 7 -3 Q11 -12 16 -20 L15 -4 Q14 3 22 -5'),
    'д':running(22,'Q12 -26 17 -16 Q11 -24 5 -10 Q2 3 12 -3 L19 -18 C17 -3 13 19 5 15 C-2 11 12 3 22 -5'),
    'в':running(20,'C8 -10 20 -36 12 -32 C4 -28 -1 8 13 -2 C21 -9 15 -21 6 -11 Q8 3 20 -5'),
    'м':running(29,'L6 -4 L14 -20 L13 -3 L25 -19 C23 -11 17 6 29 -5'),
    'н':running(24,'L9 -19 L4 -1 Q7 -12 12 -10 Q18 -7 21 -19 L17 -3 Q17 2 24 -5'),
    'ш':running(32,'L9 -19 Q-2 14 13 -5 L18 -19 Q8 13 23 -5 L28 -19 Q20 8 32 -5'),
    'r':running(18,'L9 -19 L4 -1 C6 -7 17 -27 17 -15 Q10 -14 18 -5'),
    'l':running(15,'C6 -9 18 -34 12 -32 C7 -31 -2 14 15 -5'),
    'i':running(14,'Q4 -7 9 -18 Q2 7 14 -5','M10 -25l1 -2'),
    's':running(17,'Q8 -12 12 -20 C8 -14 18 -1 7 -1 Q1 -3 7 -6 Q11 1 17 -5'),
  };
  for(const [letters,glyph] of Object.entries(alternates))for(const c of letters)library[c].push(glyph);
  // Connected block letters retain a single stem on т and a square shoulder on п.
  // The crossbar is retraced before the downstroke so it needs no separate lift.
  const block={
    т:{w:21,strokes:['M1 -19 Q9 -20 19 -19 Q14 -19.5 10 -19.5 L10 -4 Q10 3 21 -5'],exit:[21,-5,1,-.7]},
    п:running(22,'Q3 -8 4 -18 Q11 -20 17 -18 L17 -4 Q17 2 22 -5'),
    р:running(22,'L5 -18 L5 11 L5 -13 C12 -27 23 -16 16 -6 Q12 -1 6 -5 Q12 2 22 -5'),
    ч:running(21,'L4 -18 L4 -11 Q4 -6 15 -10 L16 -19 L16 -3 Q16 2 21 -5'),
    а:running(21,'Q3 -8 5 -14 Q10 -22 15 -15 C5 -25 0 0 10 -1 Q15 -2 16 -18 L16 -4 Q16 2 21 -5'),
    о:running(21,'Q4 -9 5 -14 C9 -25 20 -17 16 -6 C12 5 0 -2 5 -14 Q4 5 21 -5'),
    и:running(22,'L5 -19 L5 -2 Q6 1 17 -18 L17 -4 Q17 1 22 -5'),
    е:running(19,'Q3 -6 4 -10 L15 -10 C17 -22 4 -21 4 -10 Q4 5 19 -5'),
    с:running(18,'Q4 -9 6 -15 Q10 -21 15 -16 C7 -26 0 -3 8 -1 Q13 0 18 -5'),
    н:running(22,'L5 -19 L5 -1 L5 -10 L17 -10 L17 -19 L17 -3 Q17 1 22 -5'),
    л:running(21,'Q3 0 5 -5 L10 -19 L16 -3 Q17 1 21 -5'),
    у:running(21,'L4 -18 Q6 -8 12 -3 L18 -19 C12 2 7 14 3 10 Q2 7 21 -5'),
  };
  const blockForms={};
  for(const [c,g] of Object.entries(block))blockForms[c]=library[c].push(g)-1;
  const distinctions={
    т:[
      {w:20,strokes:['M2 -19 L18 -19','M10 -19 L10 0']},
      running(31,'Q4 -8 6 -19 L5 -1 C6 -23 17 -26 16 -13 L15 -1 C16 -22 27 -25 26 -14 L25 -4 Q25 3 31 -5'),
      running(29,'L7 -18 L4 -1 Q16 -30 15 -14 L13 -1 Q25 -31 24 -13 Q20 5 29 -5','M6 -25 Q15 -23 26 -26'),
      running(27,'L6 -18 L4 -1 L14 -19 L12 -1 L23 -19 L21 -4 Q21 2 27 -5'),
    ],
    п:[
      {w:20,strokes:['M3 0 L3 -19 L17 -19 L17 0']},
      running(24,'Q4 -9 6 -19 L5 -1 C5 -24 20 -24 19 -13 L18 -5 Q18 2 24 -5'),
      running(20,'L7 -20 L4 -1 L8 -16 L17 -19 L15 -4 Q15 2 20 -5'),
      running(22,'Q5 -11 4 -2 L5 -16 C5 -20 17 -21 18 -17 Q14 5 22 -5'),
    ],
    р:[
      {w:19,strokes:['M3 10 L3 -18 L3 -12 C5 -22 17 -22 16 -10 C15 0 6 0 3 -6']},
      running(22,'L7 -19 C6 -1 7 16 2 13 C-2 10 9 -23 16 -18 Q21 -14 14 -3 Q11 1 22 -5'),
      running(23,'L6 -19 L5 13 L6 -11 C9 -25 21 -21 18 -10 Q16 -3 7 -5 Q14 0 23 -5'),
      running(20,'L8 -21 L2 14 Q9 -22 16 -18 C20 -16 9 4 20 -5'),
    ],
    ч:[
      {w:20,strokes:['M3 -19 L3 -11 Q3 -7 16 -10 L16 -19 L16 0']},
      running(22,'Q5 -9 6 -19 C1 -2 12 -5 18 -16 L19 -20 L16 -3 Q16 3 22 -5'),
      running(19,'L6 -18 L4 -9 L14 -10 L16 -19 L14 -3 Q14 2 19 -5'),
      running(24,'Q6 -9 7 -17 C7 -22 2 -19 5 -12 C8 -3 18 -10 20 -19 Q13 6 24 -5'),
    ],
  };
  for(const [c,forms] of Object.entries(distinctions))library[c].push(...forms);
  const families = {
    round:{name:'Связный округлый',slant:8,spacing:15,joins:95,roughness:18,size:100},
    angular:{name:'Угловатый',slant:14,spacing:20,joins:60,roughness:30,size:95},
    print:{name:'Полупечатный',slant:1,spacing:38,joins:20,roughness:14,size:100},
    swift:{name:'Беглый',slant:13,spacing:11,joins:94,roughness:30,size:100},
    mixed:{name:'Смешанный',slant:4,spacing:16,joins:68,roughness:21,size:100},
    tall:{name:'Узкий с петлями',slant:8,spacing:8,joins:95,roughness:23,size:100,width:55},
  };
  function withFamily(profile, family) {
    const draft = {...profile,family};
    if(!profile.locked.includes('width')&&(family==='tall'||profile.family==='tall')){
      draft.width=families[family].width??100;
    }
    for (const key of ['slant','spacing','joins','roughness','size']) {
      if (!profile.locked.includes(key)) draft[key]=families[family][key];
    }
    return draft;
  }
  function baseForm(family, char) {
    if(styles[family]?.[char]!==undefined)return styles[family][char];
    if (family==='print') return char==='д' ? 2 : 1;
    if (family==='angular' && originalCount[char]>=3) {
      return 'МмЖжКкШшЩщТтДдИАNMWVKXZkvwxz47'.includes(char) ? 1 : 2;
    }
    return 0;
  }
  const accents = new Map();
  function lookup(char) {
    if (library[char]) return {key:char, variants:library[char]};
    if (!accents.has(char)) accents.set(char, window.PocherkAccents.lookup(char,library));
    return accents.get(char);
  }
  const wordPart=char=>char!==undefined && /[\p{L}\p{M}\p{N}]/u.test(char);
  function takeLine(chars,shapes,first,limit,space,hyphenWidth) {
    const stops=[0];
    let end=first,x=0;
    while(end<chars.length && chars[end]!=='\n') {
      const advance=shapes[end]?.advance??space(end);
      if(end>first && x+advance>limit) break;
      x+=advance;stops.push(x);end++;
    }
    let hyphen=0;
    if(wordPart(chars[end-1]) && wordPart(chars[end]) && end>first) {
      let split=end;
      while(split>first && wordPart(chars[split-1]) &&
            (stops[split-first]+hyphenWidth>limit || /\p{M}/u.test(chars[split]))) split--;
      if(split>first && wordPart(chars[split-1])) {
        // Keep at least two letters on both sides when space permits.
        // A very narrow first word must still make progress.
        let at=split;
        if(!wordPart(chars[at+1]))at--;
        while(at>first && /\p{M}/u.test(chars[at]))at--;
        if(at-first>=2) {
          if(wordPart(chars[at-1]) && !wordPart(chars[at-2]))at--;
          split=at;
        }
      }
      if(split>first) {
        end=split;
        stops.length=end-first+1;
        if(wordPart(chars[end-1])) {
          hyphen=hyphenWidth;
          stops[stops.length-1]+=hyphen;
        }
      }
    }
    // Spaces that fall across a soft wrap still belong to the source line.
    while(end<chars.length && /[^\S\n]/u.test(chars[end])) {
      stops.push(Math.min(limit,stops.at(-1)+space(end)));end++;
    }
    return {first,end,next:chars[end]==='\n'?end+1:end,stops,hyphen};
  }
  function layoutText(text, profile, options = {}) {
    const width = options.width ?? 625;
    const left = options.paper ? 45 : 14;
    const right = options.paper ? 24 : 18;
    const top = options.paper ? 63 : 54;
    const scale = (profile.size ?? 100)/100;
    const lineHeight = options.lineHeight ?? (options.paper ? 60 : 48)*scale;
    const chars = Array.from(text.normalize('NFC').replace(/\r\n?/g, '\n'));
    const absent = new Set();
    const {random,makeVariation} = window.PocherkVariation;
    const seed = profile.seed ?? 0;
    const shapes = chars.map((char, index) => {
      const personal = profile.handwritten;
      const entry = personal ? null : lookup(char);
      const recorded = profile.personalForms?.[char];
      const useRecorded = recorded && options.force?.[entry?.key ?? char] === undefined;
      let glyph;
      if (personal && personal[char]) {
        glyph=personal[char];
      } else if (useRecorded) {
        glyph=recorded;
      } else if (entry) {
        const choices = profile.forms[entry.key];
        let form=options.force?.[entry.key]??choices?.[0]??baseForm(profile.family,entry.key);
        if(choices?.length>1&&options.force?.[entry.key]===undefined){
          const left=/\p{L}/u.test(chars[index-1]??''),right=/\p{L}/u.test(chars[index+1]??'');
          const weight=i=>{
            const g=entry.variants[i];
            return 1+Number(left&&!!g?.entry)+Number(right&&!!g?.exit)+Number(!right&&!g?.exit);
          };
          let draw=random(seed,index,1)*choices.reduce((sum,i)=>sum+weight(i),0);
          for(const i of choices)if((draw-=weight(i))<0){form=i;break;}
        }
        glyph = entry.variants[form] ?? entry.variants[0];
      } else {
        if (/\s/u.test(char)) return null;
        absent.add(char);
        glyph = { w:18, strokes:['M1 -18h13v18H1z M3 -2l9 -14'] };
      }
      return {glyph,key:useRecorded ? char : entry?.key ?? (personal ? char : undefined),pending:personal && !personal[char]};
    });
    // Decide once per pair. Never plan across a space, a lifted form or a mark.
    for(let i=1;i<shapes.length;i++){
      if(shapes[i-1]?.glyph.exit&&shapes[i]?.glyph.entry&&random(seed,i,5)<profile.joins/100){
        shapes[i].incoming=transition(chars[i-1],chars[i],profile,i,shapes[i-1].glyph.exit,shapes[i].glyph.entry);
      }
    }
    for(const [i,shape] of shapes.entries())if(shape) {
      const next=shapes[i+1]?.incoming;
      const style=makeVariation(profile,i,shape.glyph,next?chars[i+1]:undefined,shape.incoming,shapes[i+1]?.incoming);
      shape.style=style;
      shape.advance=shape.glyph.w*style.sx+style.gap;
    }
    const lineStarts=[],hyphens=[];
    const compact=profile.width>=45&&profile.width<80?Math.sqrt(profile.width/80):1;
    const wordGap=(12+(profile.spacing??20)/12)*scale*compact;
    // Existing widths and families keep their line breaks on reopening.
    const swing=compact<1||styles[profile.family] ? .24*Math.max(0,Math.min(100,profile.rhythm??55))/100 : 0;
    const space=i=>wordGap*(swing&&chars[i]===' '&&wordPart(chars[i-1])&&wordPart(chars[i+1])
      ?1+swing*(random(seed,i,57)*2-1):1);
    let first=0,widest=left;
    do {
      const row=takeLine(chars,shapes,first,options.wrap?width-left-right:Infinity,space,12*scale);
      const line=lineStarts.length;
      lineStarts.push(first);
      for(let i=first;i<row.end;i++) if(shapes[i]) {
        shapes[i].x=left+row.stops[i-first];shapes[i].line=line;
      }
      const endX=left+row.stops.at(-1);
      widest=Math.max(widest,endX);
      if(row.hyphen) hyphens.push({line,endX,width:row.hyphen});
      if(row.end===chars.length) break;
      first=row.next;
    } while(true);
    return {chars,shapes,space,lineStarts,lineHeight,top,width,widest,right,absent,hyphens};
  }
  const side=([x,y],[u,v],[a,b])=>(u-x)*(b-y)-(v-y)*(a-x);
  function crosses([a,b],[c,d]) {
    for(let k=0;k<2;k++)if(Math.max(a[k],b[k])<Math.min(c[k],d[k])||Math.max(c[k],d[k])<Math.min(a[k],b[k]))return false;
    return side(a,b,c)*side(a,b,d)<=0 && side(c,d,a)*side(c,d,b)<=0;
  }
  // Height offsets, outgoing and incoming curvature. Context biases the
  // choice while a stable per-occurrence seed breaks repeated silhouettes.
  const transitions=[
    [0,0,0,0], [2,4,.38,.25], [-4,-3,-.35,-.25], [4,-4,.20,-.27],
    [-4,3,-.24,.24], [1,1,-.42,.42], [2,0,.45,-.45], [-1,-1,.06,.06],
    [1,2,.08,.35], [-1,-2,-.29,-.05], [2,0,.25,.04], [0,-1,.04,-.32],
    [1,-1,.18,-.22], [-1,1,-.17,.24], [0,2,.04,.12], [-2,0,-.11,-.04]
  ];
  function transition(left,right,profile,index,exit,entry){
    const pair=Math.imul(left.codePointAt(0),31)^right.codePointAt(0);
    const {random}=window.PocherkVariation,seed=profile.seed??0;
    const strength=Math.max(0,Math.min(100,profile.flourish??55))/100;
    const pick=random(seed,index,pair),balance=random(seed,index,pair^0x25d1);
    const roll=random(seed,index,pair^0x7e21);
    // Tall outgoing ovals need a descent, while adjacent stems should
    // not acquire an extra peak that reads as another letter.
    const stems='иптшщцчнmnui',rising='птрчиншnmur'.includes(right);
    const crowded=stems.includes(left)&&rising;
    const low='лмя'.includes(right);
    const drop=entry[1]-exit[1];
    const kinds=crowded?[0,7,8,10,12,13,14,15]:
      low?[1,8,10,14]:drop>3?[4,5,8,13,15]:
      drop< -3?[3,6,9,11,12]:rising?[0,3,7,10,11,12]:null;
    const kind=kinds&&roll<.82?kinds[Math.floor(roll*kinds.length/.82)]:
      Math.floor(random(seed,index,pair^0x2da3)*transitions.length);
    const preference=profile.connection;
    const preferred=preference==='wave'?[2,-2,.52,-.55]:preference==='arch'?[-3,-2,-.55,-.38]:
      preference==='flat'?[0,0,.05,-.06]:null;
    const use=preferred&&random(seed,index,pair^0xb854)<.73;
    const [out,into,bow,returnBow]=use?preferred:transitions[kind];
    const amplitude=Math.sqrt(strength)*(.78+.42*pick)*(crowded ? .64 : 1);
    // Borrow a little of each terminal to give the curve space. The advance
    // and line breaks stay fixed. Do not retract either end on a plain join.
    const shorten=kind===0?0:amplitude*(.7+1.25*balance);
    return {kind,pick,balance,strength,shorten,start:out*amplitude,end:into*amplitude,bow:bow*amplitude,returnBow:returnBow*amplitude};
  }
  function pairCurve([a,b,u,v],[c,d,s,t],plan,neighbors) {
    const {pick,strength:flourish,balance,bow,returnBow}=plan;
    const dx=c-a,dy=d-b,length=Math.hypot(dx,dy);
    if(dx<.4||length>=20||Math.abs(dy)>12)return;
    const edges=neighbors().filter(([p,q])=>Math.max(p[0],q[0])>=a&&Math.min(p[0],q[0])<=c);
    // Vary the reach of both handles and where the change of direction
    // happens. Cap their sum in X so even a steep transition cannot loop.
    const reach=.31+flourish*(.1+.66*pick);
    const skew=flourish*(balance-.5)*1.5;
    const out=reach*(1+skew),into=reach*(1-skew);
    const cap=Math.min(1,.94*dx/(length*Math.max(.01,out*u+into*s)),.97/Math.max(out,into));
    const variants=[[out*cap,into*cap,true],[.25,.25,false],[0,0,false]];
    for(const [out,into,shaped] of variants){
      const p=[a,b],q=[c,d];
      const m=out?[a+length*out*u,b+length*out*v]:[a+dx/3,b+dy/3];
      const n=into?[c-length*into*s,d-length*into*t]:[c-dx/3,d-dy/3];
      if(shaped&&plan.kind){
        const shift=Math.min(7,dx*1.4);
        const blend=flourish*(plan.kind===7 ? .95 : .63);
        m[1]+=(b+dy*(m[0]-a)/dx-m[1])*blend+shift*bow;
        n[1]+=(b+dy*(n[0]-a)/dx-n[1])*blend+shift*returnBow;
      }
      if(m[0]<a||n[0]>c||n[0]<m[0])continue;
      // Bound vertical overshoot by the actual gap after slant and compression.
      // A wide bow on a narrow gap produces a spike between adjacent stems.
      const margin=Math.min(2.6,dx*.44);
      for(const handle of [m,n]){
        handle[1]=Math.max(Math.min(b,d)-margin,Math.min(Math.max(b,d)+margin,handle[1]));
      }
      const curve=[];
      window.PocherkVariation.flatten(curve,p,m,n,q);
      // Endpoints coincide with the adjoining strokes. Exclude only that contact.
      for(const k of [0,1]){
        p[k]+=(curve[0][1][k]-p[k])*.01;
        q[k]+=(curve.at(-1)[0][k]-q[k])*.01;
      }
      if(!curve.some(line=>edges.some(edge=>crosses(line,edge))))return `M${a} ${b}C${m.join(' ')} ${n.join(' ')} ${c} ${d}`;
    }
  }
  function paint(layout,profile,interactive,segment,accent) {
    const {chars,shapes,lineHeight,top}=layout;
    const end=segment?.end ?? chars.length;
    const flow = svg('g', {fill:'none',stroke:'#253e7b','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round'});
    // Finish a connected run before returning for accents and crossbars.
    // sheet-job can then concatenate the main paths on both sides of a join.
    const deferred=[];
    function finishRun() {
      for(const mark of deferred)flow.append(mark);
      deferred.length=0;
    }
    let previous=null, previousLine=-1,previousEdges;
    for(let i=segment?.first ?? 0; i<end; i++) {
      const shape=shapes[i];
      if(!shape) { previous=null; finishRun(); continue; }
      const {glyph:g,style}=shape, char=chars[i];
      const x=segment?14+segment.stops[i-segment.first]:shape.x;
      const line=segment?0:shape.line;
      const baseline=top+line*lineHeight;
      if(line!==previousLine) previous=null;
      previousLine=line;
      const start = g.entry && style.anchor(g.entry,x,baseline);
      let edges;
      const currentEdges=()=>edges??=style.edges(g,x,baseline);
      const color=accent?.(i)?{stroke:'#a5314b'}:{};
      let connected=false;
      if (previous && start && shape.incoming) {
        const d=pairCurve(previous,start,shape.incoming,()=>previousEdges().concat(currentEdges()));
        if(d) {
          flow.append(svg('path',{'data-pen-join':i,d,...color}));
          connected=true;
        }
      }
      if(!connected && deferred.length)finishRun();
      previousEdges=currentEdges;
      const transform=`matrix(${style.sx} 0 ${style.shear} ${style.sy} ${x} ${baseline+style.dy})`;
      const group = svg('g', {transform,...color});
      if (shape.pending) {
        const label=svg('text',{x:0,y:0,fill:'#8b92a0',stroke:'none','font-size':24,'font-family':'sans-serif'});
        label.textContent=char;
        group.append(label);
      } else {
        let marks;
        if(g.exit && g.strokes.length>1) {
          marks=svg('g',{transform,...color});
          if(interactive && shape.key)marks.dataset.letter=shape.key;
          deferred.push(marks);
        }
        for (const [j,d] of g.strokes.entries()) {
          const target=j>0 && marks ? marks : group;
          target.append(svg('path', {d:style.path(d)}));
        }
      }
      if (interactive && shape.key) {
        group.dataset.letter = shape.key;
        group.setAttribute('class', 'letter-hit');
        const title = svg('title'); title.textContent = 'Выбрать форму «' + shape.key + '»'; group.prepend(title);
        group.prepend(svg('rect',{x:0,y:-36,width:g.w+2,height:48,fill:'transparent',stroke:'none',class:'hit-area'}));
      }
      flow.append(group);
      previous = g.exit && style.anchor(g.exit,x,baseline);
    }
    finishRun();
    const marks=segment?(segment.hyphen?[{line:0,endX:14+segment.stops.at(-1),width:segment.hyphen}]:[]):layout.hyphens;
    for(const {line,endX,width} of marks) {
      const y=top+line*lineHeight-width*.7;
      flow.append(svg('path',{'data-line-hyphen':'',d:`M${endX-width*.9} ${y}h${width*.75}`}));
    }
    return flow;
  }
  // Shape once per document. The page compositor supplies the available
  // width of each line after placing figures in physical coordinates.
  function writer(text,profile) {
    const layout=layoutText(text,profile), {chars,shapes,space}=layout;
    const hyphenWidth=12*(profile.size??100)/100;
    return {chars,absent:[...layout.absent],take:(first,limit)=>takeLine(chars,shapes,first,limit,space,hyphenWidth),
      paint:(segment,interactive,accent)=>paint(layout,profile,interactive,segment,accent)};
  }
  function render(text, profile, options = {}) {
    const layout=layoutText(text,profile,options);
    const {width,top,lineStarts,lineHeight,widest,right,absent}=layout;
    const baseline=top+(lineStarts.length-1)*lineHeight;
    const flow=paint(layout,profile,options.interactive);
    const height = options.paper ? Math.max(top + 3 * lineHeight + 22, baseline + 29) : baseline + 23;
    const page = svg('svg',{xmlns:ns,viewBox:`0 0 ${options.wrap ? width : widest + right + 3} ${height}`,class:'page-svg',role:'img','aria-label':text || 'Чистый лист'});
    if (options.paper) {
      const ruling = svg('g',{'aria-hidden':true});
      for(let y=top - lineHeight/2; y<height; y+=lineHeight/2) ruling.append(svg('path',{d:`M0 ${y}h${width}`,stroke:'#d6e1ea','stroke-width':.7}));
      ruling.append(svg('path',{d:`M30 0v${height}`,stroke:'#ebb7b7','stroke-width':1}));
      page.append(ruling);
    }
    page.append(flow);
    return {page, absent};
  }
  function download(text,profile) {
    const {page,absent}=render(text,profile,{paper:true,wrap:true});
    if (!text.trim() || absent.size) return;
    page.firstElementChild.remove();
    const box=page.viewBox.baseVal;
    page.setAttribute('width',box.width); page.setAttribute('height',box.height);
    const blob=new Blob([new XMLSerializer().serializeToString(page)],{type:'image/svg+xml;charset=utf-8'});
    const url=URL.createObjectURL(blob), link=document.createElement('a');
    link.href=url; link.download='roscherk.svg'; link.click();
    setTimeout(()=>URL.revokeObjectURL(url),15000);
  }
  window.PocherkPen = { render, writer, svg, library, blockForms, originalCount, legacyCount, families, withFamily, baseForm, download };
})();
