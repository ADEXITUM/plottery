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
  const families = {
    round:{name:'Связный округлый',slant:8,spacing:15,joins:95,roughness:18,size:100},
    angular:{name:'Угловатый',slant:14,spacing:20,joins:60,roughness:30,size:95},
    print:{name:'Полупечатный',slant:1,spacing:38,joins:20,roughness:14,size:100},
  };
  function baseForm(family, char) {
    if (family==='print') return char==='д' ? 2 : 1;
    if (family==='angular' && library[char].length>=3) {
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
      const style = makeVariation(profile,index);
      let glyph;
      if (personal && personal[char]) {
        glyph=personal[char];
      } else if (useRecorded) {
        glyph=recorded;
      } else if (entry) {
        const choices = profile.forms[entry.key];
        const form = options.force?.[entry.key] ?? (choices?.length ? choices[Math.floor(random(seed,index,1)*choices.length)] : baseForm(profile.family,entry.key));
        glyph = entry.variants[form] ?? entry.variants[0];
      } else {
        if (/\s/u.test(char)) return null;
        absent.add(char);
        glyph = { w:18, strokes:['M1 -18h13v18H1z M3 -2l9 -14'] };
      }
      return {glyph,style,key:useRecorded ? char : entry?.key ?? (personal ? char : undefined),pending:personal && !personal[char],advance:glyph.w*style.sx+style.gap};
    });
    let x = left, widest = left;
    const lineStarts = [0];
    function newline(nextIndex) { x = left; lineStarts.push(nextIndex); }
    for (const [i, char] of chars.entries()) {
      const shape = shapes[i];
      if (!shape) {
        if (char === '\n') newline(i+1);
        else x += (12 + (profile.spacing ?? 20)/12)*scale;
        continue;
      }
      if (options.wrap && (i === 0 || !shapes[i - 1])) {
        let wordWidth = 0;
        for (let j = i; j < chars.length && shapes[j]; j++) wordWidth += shapes[j].advance;
        if (x > left && x + wordWidth > width - right) newline(i);
      }
      if (options.wrap && x > left && x + shape.advance > width - right) newline(i);
      shape.x=x; shape.line=lineStarts.length-1;
      x+=shape.advance; widest=Math.max(widest,x);
    }
    return {chars,shapes,lineStarts,lineHeight,top,width,widest,right,absent};
  }
  function paint(layout,profile,interactive,firstLine=0,lineCount=layout.lineStarts.length,offsetRows=0,segment) {
    const {chars,shapes,lineStarts,lineHeight,top}=layout;
    const end=segment?.end ?? lineStarts[firstLine+lineCount] ?? chars.length;
    const seed=profile.seed ?? 0, {random}=window.PocherkVariation;
    const flow = svg('g', {fill:'none',stroke:'#253e7b','stroke-width':1.7,'stroke-linecap':'round','stroke-linejoin':'round'});
    let previous=null, previousLine=-1;
    for(let i=segment?.first ?? lineStarts[firstLine]; i<end; i++) {
      const shape=shapes[i];
      if(!shape) { previous=null; continue; }
      const {glyph:g,style}=shape, char=chars[i];
      const x=segment?14+segment.stops[i-segment.first]:shape.x;
      const line=segment?0:shape.line;
      const baseline=top+(line-firstLine+offsetRows)*lineHeight;
      if(line!==previousLine) previous=null;
      previousLine=line;
      const start = g.entry && style.anchor(g.entry,x,baseline);
      if (previous && start && random(seed,i,5) < profile.joins / 100) {
        const [a,b,u,v] = previous, [c,d,s,t] = start;
        const length = Math.hypot(c-a,d-b);
        if (length < 20 && c >= a - 1) {
          const h = length / 3;
          flow.append(svg('path', { 'data-pen-join':'', d:`M${a} ${b}C${a+h*u} ${b+h*v} ${c-h*s} ${d-h*t} ${c} ${d}` }));
        }
      }
      const group = svg('g', {transform:`matrix(${style.sx} 0 ${style.shear} ${style.sy} ${x} ${baseline+style.dy})`});
      if (shape.pending) {
        const label=svg('text',{x:0,y:0,fill:'#8b92a0',stroke:'none','font-size':24,'font-family':'sans-serif'});
        label.textContent=char;
        group.append(label);
      } else {
        for (const d of g.strokes) group.append(svg('path', {d:style.path(d)}));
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
    return flow;
  }
  function paginate(text,profile,options,linesPerPage) {
    const layout=layoutText(text,profile,options);
    return {
      count:Math.ceil(layout.lineStarts.length/linesPerPage), absent:[...layout.absent],
      text(pageNumber) {
        const start=layout.lineStarts[pageNumber*linesPerPage];
        const end=layout.lineStarts[(pageNumber+1)*linesPerPage] ?? layout.chars.length;
        return layout.chars.slice(start,end).join('');
      },
      flow(pageNumber,interactive=false) {
        return paint(layout,profile,interactive,pageNumber*linesPerPage,linesPerPage);
      },
    };
  }
  function lines(text,profile,options) {
    const layout=layoutText(text,profile,options);
    return {
      starts:layout.lineStarts, absent:[...layout.absent],
      flow:(first,count,offset,interactive)=>paint(layout,profile,interactive,first,count,offset),
      text:(first,count)=>layout.chars.slice(layout.lineStarts[first],layout.lineStarts[first+count]).join(''),
    };
  }
  // Shape once per document. The page compositor supplies the available
  // width of each line after placing figures in physical coordinates.
  function writer(text,profile) {
    const layout=layoutText(text,profile), {chars,shapes}=layout;
    const space=(12+(profile.spacing??20)/12)*(profile.size??100)/100;
    const wordWidth=new Map();
    let width=0;
    for(let i=chars.length-1;i>=0;i--) {
      width=shapes[i]?width+shapes[i].advance:0;
      if(shapes[i] && !shapes[i-1]) wordWidth.set(i,width);
    }
    function take(first,limit) {
      const stops=[0];
      let end=first,x=0;
      while(end<chars.length && chars[end]!=='\n') {
        const advance=shapes[end]?.advance??space;
        if(end>first && (x+(wordWidth.get(end)??0)>limit || x+advance>limit)) break;
        x+=advance;stops.push(x);end++;
      }
      return {first,end,next:chars[end]==='\n'?end+1:end,stops};
    }
    return {chars,absent:[...layout.absent],take,
      paint:(segment,interactive)=>paint(layout,profile,interactive,0,1,0,segment)};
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
  window.PocherkPen = { render, paginate, lines, writer, svg, library, families, baseForm, download };
})();
