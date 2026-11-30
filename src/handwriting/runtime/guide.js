(() => {
  'use strict';
  const {render,library,families} = window.PocherkPen;
  const $ = id=>document.getElementById(id);
  const copy = value=>JSON.parse(JSON.stringify(value));
  const limits = {spacing:[0,80,20],slant:[-8,22,8],size:[80,120,14],joins:[0,100,40],roughness:[0,100,33]};
  const reasons = {
    spacing:['Интервалы','Теснее','Шире'], slant:['Наклон','Левее','Правее'],
    joins:['Соединения','Больше отрывов','Больше связок'], roughness:['Небрежность','Ровнее','Небрежнее'],
    size:['Размер','Мельче','Крупнее'],
  };
  const texts = {
    ru:{card:'Маша пишет\nписьмо.', sample:'Маша пишет маме из Перми. К письму она приложила рисунок: мост, шумную площадь и маленький дом у воды.',pair:'Маша пишет письмо.'},
    en:{card:'Mira writes\na letter.', sample:'Mira writes a letter to her mother. She draws a little map on the last page and marks the quiet road from the bridge to the market.',pair:'Mira writes a letter.'},
  };
  const maxTurns=5;
  let session, config, trail;

  function element(tag,text,cls) {
    const el=document.createElement(tag);
    if (text) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  }
  function button(label,fn,cls='guide-action') {
    const el=element('button',label,cls); el.onclick=fn; return el;
  }
  function action(label,fn,primary=false) {
    $('guide-controls').append(button(label,fn,primary?'guide-action accent':'guide-action'));
  }
  function change(edit) {
    trail.push(copy(session)); edit(); draw();
  }
  function go(screen) {change(()=>{session.screen=screen;});}
  function title(heading,hint) {
    $('guide-title').textContent=heading; $('guide-hint').textContent=hint;
  }
  function applyFamily(profile,key) {
    const draft=copy(profile);
    draft.family=key;
    for (const k of Object.keys(limits)) if (!draft.locked.includes(k)) draft[k]=families[key][k];
    return draft;
  }
  function shownText() {return session.editText || texts[session.lang].sample;}
  function formOf(c) {return session.draft.forms[c];}
  function suggestedLetter() {
    const scores=new Map();
    const own=window.PocherkStrokes.forProfile(session.draft).personalForms;
    for (const c of shownText()) {
      if (!library[c] || own?.[c] || formOf(c)!==undefined || session.asked.includes(c) || !/\p{L}|\d/u.test(c)) continue;
      scores.set(c,(scores.get(c) || 0)+1);
    }
    return [...scores].sort((a,b)=>b[1]-a[1])[0]?.[0];
  }
  function suggestRefinement() {
    const letter=suggestedLetter(), last=session.asked.at(-1);
    const related={spacing:'joins',joins:'spacing',roughness:'slant',slant:'size',size:'spacing'};
    const available=k=>k && !session.asked.includes(k) && !session.draft.locked.includes(k);
    const pair=related[last];
    const axis=available(pair) ? pair : Object.keys(reasons).find(available);
    if (letter && (!last || !axis || (last in reasons && axis!==pair))) {
      pickLetter(letter);
    } else if (axis) {
      change(()=>{session.axis=axis; session.screen='pair';});
    } else beginReview();
  }
  function pickLetter(c) {
    change(()=>{
      session.letter=c; session.picks=[...(formOf(c) || [])]; session.screen='letter';
    });
  }
  function paper(text,profile,editable=false) {
    const el=element('div','', 'guide-paper');
    const page=render(text,window.PocherkStrokes.forProfile(profile),{paper:true,wrap:true,width:655,interactive:editable}).page;
    el.append(page);
    if (editable) el.onclick=e=>{
      const c=e.target.closest('[data-letter]')?.dataset.letter;
      if (library[c]) pickLetter(c);
    };
    return el;
  }
  function compareCards(items,text) {
    const row=element('div','','guide-cards');
    const pages=items.map(item=>render(text,window.PocherkStrokes.forProfile(item.profile),{force:item.force}).page);
    const w=Math.max(...pages.map(p=>p.viewBox.baseVal.width));
    const h=Math.max(...pages.map(p=>p.viewBox.baseVal.height));
    items.forEach((item,i)=>{
      const card=button('',item.choose,'guide-card');
      pages[i].setAttribute('viewBox',`0 0 ${w} ${h}`);
      card.append(pages[i],element('span',item.label));
      if (item.pressed!==undefined) card.setAttribute('aria-pressed',item.pressed);
      row.append(card);
    });
    $('guide-body').append(row);
    return row;
  }
  function base() {
    const customized=session.draft.locked.length || Object.keys(session.draft.forms).length;
    title('Какой образец ближе?', 'Сравните одну фразу в трёх почерках.'+(customized?' Ранее выбранные буквы и параметры уже учтены.':' Выберите тот, которым вы могли бы написать записку.'));
    const languages=element('div','','switch guide-language');
    for (const [lang,label] of [['ru','Русский'],['en','English']]) {
      const b=button(label,()=>{session.lang=lang; draw();},'');
      b.setAttribute('aria-pressed',session.lang===lang); languages.append(b);
    }
    $('guide-body').append(languages);
    compareCards(Object.entries(families).map(([key,f])=>{
      const candidate=applyFamily(session.draft,key);
      return {profile:candidate,label:f.name,choose:()=>change(()=>{
        session.draft=candidate; session.baseline=applyFamily(config.profile,key);
        session.editText=null; session.screen='feedback';
      })};
    }),texts[session.lang].card);
    action('Ни один — написать с нуля',()=>window.PocherkNotebook.open());
  }
  function feedback() {
    title('Похоже на ваш почерк?', 'Оцените абзац целиком. Если мешает конкретная буква, нажмите на неё в тексте.');
    $('guide-body').append(paper(shownText(),session.draft,true));
    action('Да, проверить на новом тексте',beginReview,true);
    action('Не совсем',()=>go('reasons'));
    action('Предложить уточнение',suggestRefinement);
    action('Нет, другой образец',()=>go('base'));
  }
  function reasonList() {
    title('Что хочется изменить?', 'Выберите одну причину. Для сравнения сохраняются текст и случайные отклонения.');
    const candidate=suggestedLetter(), list=element('div','','guide-reasons');
    if (candidate) list.append(button('Форма буквы «'+candidate+'»',()=>pickLetter(candidate)));
    for (const [k,[name]] of Object.entries(reasons)) {
      if (!session.asked.includes(k)) list.append(button(name,()=>change(()=>{session.axis=k; session.screen='pair';})));
    }
    $('guide-body').append(list,paper(shownText(),session.draft,true));
    const chooser=element('select');
    chooser.setAttribute('aria-label','Выбрать символ из абзаца');
    chooser.append(new Option('Выбрать символ из абзаца…',''));
    for (const c of new Set(shownText())) if (library[c]) chooser.append(new Option(c,c));
    chooser.onchange=()=>{if (chooser.value) pickLetter(chooser.value);};
    $('guide-body').append(chooser);
    action('Перейти к проверке',beginReview);
  }
  function finishTurn(tag,edit=()=>{}) {
    change(()=>{
      edit();
      session.asked.push(tag); session.turns++;
      if (session.turns>=maxTurns) newReview();
      else session.screen='feedback';
    });
  }
  function pair() {
    const k=session.axis, [name,lowLabel,highLabel]=reasons[k];
    title(name+' — какой вариант ближе?', 'Меняется только один параметр. Можно оставить текущее значение.');
    const [min,max,step]=limits[k], v=session.draft[k];
    const values=[Math.max(min,v-step),Math.min(max,v+step)];
    const items=values.map((value,i)=>({
      profile:{...session.draft,[k]:value}, label:[lowLabel,highLabel][i],
      choose:()=>finishTurn(k,()=>{
        session.draft[k]=value;
        if (!session.draft.locked.includes(k)) session.draft.locked.push(k);
      }),
    }));
    const row=compareCards(items,texts[session.lang].pair);
    // Unjoinable forms can make even very different join settings look identical.
    if (row.children[0].firstChild.innerHTML===row.children[1].firstChild.innerHTML) {
      row.remove();
      $('guide-body').append(element('p','В этом образце результат совпадает. Связность зависит и от выбранных форм букв.'));
      const c=suggestedLetter();
      if (c) action('Уточнить «'+c+'»',()=>pickLetter(c));
    }
    action('Оставить как есть',()=>finishTurn(k,()=>{
      if (!session.draft.locked.includes(k)) session.draft.locked.push(k);
    }));
  }
  function letter() {
    const c=session.letter, picks=session.picks;
    title('Как вы пишете «'+c+'»?', 'Сравните знак отдельно и в контексте. Можно отметить несколько вариантов.');
    const word=config.examples[c];
    const context=word.includes(' ') ? word : (session.lang==='ru' && c==='М' ? 'Маша   Москва' : word);
    const row=compareCards(config.formNames(c).map((label,i)=>({
      profile:session.draft,force:{[c]:i},label,pressed:picks.includes(i),
      choose:()=>{
        const pos=picks.indexOf(i);
        if (pos<0) picks.push(i); else picks.splice(pos,1);
        row.children[i].setAttribute('aria-pressed',picks.includes(i));
        $('guide-controls').firstElementChild.disabled=!picks.length;
      },
    })),c+'\n'+context);
    action('Применить',()=>finishTurn(c,()=>{session.draft.forms[c]=[...picks].sort();}),true);
    $('guide-controls').firstElementChild.disabled=!picks.length;
    action('Ни одна не подходит',()=>finishTurn(c,()=>{session.draft.forms[c]=null;}));
    action('Пропустить',()=>finishTurn(c));
  }
  function newReview() {
    session.reviewText=window.PocherkPassages.next(session.lang);
    session.tunedFirst=Math.random()<.5;
    session.vote=null; session.screen=session.reviewText?'blind':'ownText';
  }
  function beginReview() {change(newReview);}
  function ownText() {
    title('Новый текст для проверки','Вы уже просмотрели все проверочные абзацы на этом языке. Введите незнакомый текст.');
    const input=element('textarea'); input.rows=4; input.maxLength=1800; input.setAttribute('aria-label','Новый текст');
    $('guide-body').append(input);
    action('Сравнить',()=>change(()=>{session.reviewText=input.value.trim(); session.screen='blind';}),true);
    const submit=$('guide-controls').firstElementChild; submit.disabled=true;
    input.oninput=()=>{submit.disabled=!input.value.trim() || render(input.value,window.PocherkStrokes.forProfile(session.draft)).absent.size>0;};
  }
  function blind() {
    const profiles=session.tunedFirst ? [session.draft,session.baseline] : [session.baseline,session.draft];
    const pages=profiles.map(p=>paper(session.reviewText,p));
    if (pages[0].innerHTML===pages[1].innerHTML) {
      session.screen='verdict'; session.vote='same'; verdict(); return;
    }
    title('Какой образец ближе к вашему?', 'Это новый абзац. Один образец исходный, второй учитывает уточнения. Пролистайте и выберите.');
    const row=element('div','','blind-pair');
    pages.forEach((p,i)=>{
      const cell=element('div');
      cell.append(element('h3','Образец '+'АБ'[i]),p); row.append(cell);
    });
    $('guide-body').append(row);
    function vote(choice) {
      change(()=>{session.vote=choice; session.screen='verdict';});
    }
    action('Ближе А',()=>vote(session.tunedFirst?'tuned':'base'));
    action('Ближе Б',()=>vote(session.tunedFirst?'base':'tuned'));
    action('Одинаково',()=>vote('equal'));
  }
  function complete(status) {
    session.draft.review={status, preference:session.vote, refinements:session.turns};
    config.apply(copy(session.draft)); $('guide').close();
  }
  function verdict() {
    const notes={base:'Вам ближе исходный образец.',tuned:'Вам ближе настроенный образец.',equal:'Оба образца показались одинаково близкими.',same:'Исходный и настроенный образцы совпали.'};
    title('Похоже на ваш почерк?', notes[session.vote]+' На листе — ваш настроенный профиль.');
    $('guide-body').append(paper(session.reviewText,session.draft,session.turns<maxTurns));
    action('Да, сохранить профиль',()=>complete('confirmed'),true);
    action('Не совсем',()=>change(()=>{
      session.editText=session.reviewText;
      session.screen=session.turns>=maxTurns?'manual':'reasons';
    }));
    action('Нет',()=>go(session.turns>=maxTurns?'manual':'base'));
  }
  function manual() {
    title('Продолжить в мастерской?', 'Пять уточнений пройдены. Вы можете сохранить черновик и поправить любую букву вручную.');
    action('Сохранить черновик',()=>complete('draft'),true);
    action('Закрыть без сохранения',()=>$('guide').close());
  }
  const screens={base,feedback,reasons:reasonList,pair,letter,blind,verdict,manual,ownText};
  function draw() {
    $('guide-body').replaceChildren(); $('guide-controls').replaceChildren();
    screens[session.screen]();
    $('guide-back').hidden=!trail.length;
    $('guide-count').textContent=session.screen==='base' && !session.turns ? 'До 5 уточнений' : 'Уточнений: '+session.turns+' из '+maxTurns;
    $('guide').scrollTop=0; $('guide-title').focus({preventScroll:true});
  }
  function start(options) {
    config=options; trail=[];
    session={draft:copy(options.profile),screen:'base',lang:options.language,turns:0,asked:[],editText:null};
    $('guide-close').onclick=()=>$('guide').close();
    $('guide-back').onclick=()=>{if (trail.length) {session=trail.pop(); draw();}};
    $('guide').showModal(); draw();
  }
  window.PocherkGuide={start};
  $('notebook').addEventListener('close',()=>{if ($('guide').open) draw();});
})();
