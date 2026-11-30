(() => {
  'use strict';
  const {render,svg,download}=window.PocherkPen;
  const $=id=>document.getElementById('notebook-'+id);
  const dialog=document.getElementById('notebook');
  const key='roscherk.notebook.v1';
  const profile={forms:{},handwritten:Object.create(null),size:100,roughness:0,slant:0,spacing:18,joins:0};
  let text='Мама', selected='', letters=[], pointer=null;
  const saved=Object.create(null), drafts=new Map();

  const {valid,path,glyph}=window.PocherkStrokes;
  function install(char,strokes) {
    saved[char]=strokes;
    profile.handwritten[char]=glyph(strokes);
  }
  try {
    const stored=JSON.parse((window.frameElement?.plotteryStorage ?? localStorage).getItem(key));
    if(typeof stored?.text==='string') text=stored.text.slice(0,350);
    for (const [char,strokes] of Object.entries(stored?.letters || {})) {
      if(Array.from(char).length===1 && valid(strokes)) install(char,strokes);
    }
  } catch {}
  function persist() {
    try {(window.frameElement?.plotteryStorage ?? localStorage).setItem(key,JSON.stringify({text,letters:saved}));return true;}
    catch {return false;}
  }
  function working() {return drafts.get(selected) || saved[selected] || [];}
  function showStroke(line) {return svg('path',{d:path(line)});}
  function controls() {
    const n=working().length;
    $('undo').disabled=!n || !!pointer; $('clear').disabled=!n || !!pointer;
    $('keep').disabled=!selected || !n || !!pointer;
  }
  function select(char) {
    stopStroke(false);
    selected=char; $('letter').textContent=char?'Напишите «'+char+'»':'Введите фразу';
    $('ink').replaceChildren(...working().map(showStroke));
    for (const b of $('letters').children) b.setAttribute('aria-pressed',String(b.dataset.char===char));
    controls();
  }
  function refresh() {
    letters=[...new Set(Array.from(text.normalize('NFC')).filter(c=>!(/\s/u.test(c))))];
    const {page,absent}=render(text,profile,{paper:true,wrap:true,interactive:true});
    $('paper').replaceChildren(page);
    $('progress').textContent=absent.size ? 'Серым показаны ещё не введённые символы: '+[...absent].join(' ') :
      letters.length ? 'Все символы этой фразы написаны.' : 'Введите слово, чтобы начать.';
    $('export').disabled=!letters.length || !!absent.size;
    $('letters').replaceChildren(...letters.map(char=>{
      const b=document.createElement('button');
      b.textContent=char; b.dataset.char=char; b.dataset.saved=String(!!saved[char]);
      b.setAttribute('aria-label',char+(saved[char]?' — записано':' — ещё не введено'));
      b.onclick=()=>select(char); return b;
    }));
    select(letters.includes(selected)?selected:letters.find(c=>!saved[c]) || letters[0] || '');
  }
  function point(event) {
    const local=new DOMPoint(event.clientX,event.clientY).matrixTransform($('pad').getScreenCTM().inverse());
    const limit=(v,min,max)=>Math.round(Math.max(min,Math.min(max,v))*10)/10;
    return [limit(local.x,0,78),limit(local.y,-44,16)];
  }
  function extend(event) {
    const line=pointer.line, p=point(event), last=line.at(-1);
    if(Math.hypot(p[0]-last[0],p[1]-last[1])<.35) return;
    if(line.length>=768) pointer.line=line.filter((_,i)=>i%2===0);
    pointer.line.push(p); pointer.el.setAttribute('d',path(pointer.line));
  }
  function stopStroke(keep) {
    if(!pointer) return;
    const {id,line,el}=pointer;
    pointer=null;
    if(keep) drafts.set(selected,[...working(),line]);
    else el.remove();
    if($('pad').hasPointerCapture(id)) $('pad').releasePointerCapture(id);
    controls();
  }
  $('pad').onpointerdown=e=>{
    if(!selected || pointer || e.button!==0) return;
    if(working().length>=64) { $('status').textContent='Достигнут предел в 64 штриха для одного символа.';return; }
    const line=[point(e)], el=showStroke(line);
    $('ink').append(el); pointer={id:e.pointerId,line,el};
    $('pad').setPointerCapture(e.pointerId); controls();
  };
  $('pad').onpointermove=e=>{if(pointer?.id===e.pointerId) extend(e);};
  $('pad').onpointerup=e=>{if(pointer?.id===e.pointerId) {extend(e);stopStroke(true);}};
  $('pad').onpointercancel=$('pad').onlostpointercapture=e=>{if(pointer?.id===e.pointerId) stopStroke(false);};
  $('undo').onclick=()=>{drafts.set(selected,working().slice(0,-1));select(selected);};
  $('clear').onclick=()=>{drafts.set(selected,[]);select(selected);};
  $('keep').onclick=()=>{
    if (!valid(working())) return;
    install(selected,working()); drafts.delete(selected);
    $('status').textContent=persist()?'Сохранено «'+selected+'».':'Записано для этого сеанса. Браузер не сохранил данные на диск.';
    window.frameElement?.plotteryStorage?.useDrawing?.(selected);
    selected=letters.find(c=>!saved[c]) || selected;
    refresh();
  };
  $('text').oninput=()=>{
    text=$('text').value; refresh();
    if(!persist()) $('status').textContent='Браузер хранит изменения только в этом сеансе.';
  };
  $('paper').onclick=e=>{
    const char=e.target.closest('[data-letter]')?.dataset.letter;
    if(char) select(char);
  };
  $('export').onclick=()=>download(text,profile);
  $('close').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>stopStroke(false));
  function open() {
    $('text').value=text; $('status').textContent='';
    dialog.showModal(); refresh();
  }
  document.getElementById('start-notebook').onclick=open;
  window.PocherkNotebook={open};
})();
