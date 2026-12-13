(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const { render, svg, library } = window.PocherkPen;
  const russian = 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ';
  const latin = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const groups = {
    ru:Array.from(russian+russian.toLowerCase()), latin:Array.from(latin+latin.toLowerCase()),
    digits:Array.from('0123456789'), signs:Object.keys(window.PocherkSymbols).filter(c=>!/[0-9]/.test(c)),
  };
  const letters = Object.values(groups).flat();
  const examples = {
    ...window.PocherkSymbolExamples,
    Ш:'Шура', Щ:'Щука', П:'Поля', Р:'Рома', М:'Маша', Л:'Лида', Т:'Тома', Д:'Даша', Г:'Галя', Ж:'Женя', З:'Зоя',
    ш:'каша', щ:'роща', п:'липа', р:'море', м:'зима', л:'село', т:'лето', д:'вода', г:'нога', ж:'кожа', з:'роза',
  };
  function addWords(alphabet, words) {
    words.split(' ').forEach((word,i) => {
      const c = alphabet[i];
      examples[c] ??= word[0].toUpperCase()+word.slice(1);
      examples[c.toLowerCase()] ??= word;
    });
  }
  addWords(russian,'арбуз берег ветер гора дом ель ёж жара зима ива йод кот луна море нос окно пол река сон том утро фаза хор цель чай шов щука съезд сыр соль эхо юла яма');
  // These three letters occur inside words. Keep the selected case visible.
  Object.assign(examples,{Ъ:'СЪЕЗД',Ы:'СЫР',Ь:'СОЛЬ'});
  addWords(latin,'apple bird cloud dawn echo fern glow hill ink jade kite lake moon note oak pond quiz rose star tide unit vine wave xray yard zinc');
  Object.assign(examples,{x:'fox',X:'X-ray'});
  const samples = {ru:[
    'Шура пишет письмо.\nМаша решает пример.\nЛёша ищет щенка.',
    'Щука плывёт у моста.\nРома слушает дождь.\nЛида идёт по тропе.',
    'Полина любит лето.\nЖеня живёт у реки.\nЗоя ждёт гостей.',
    'Тихо шумит роща.\nДаша решает задачу.\nГриша пишет стихи.',
  ],latin:['Hello, June!\nWill we meet at noon?\nMeet me at the café.', 'A quiet little letter.\nZoë wrote from Zürich.\nSee you on Friday!'],
  digits:['17 мая, 09:45.\nБилет № 2048.\nСдача — 36,50 ₽.', '0123456789\n11 + 22 = 33\nСкидка 15 %'],
  signs:['«Привет!» — пишет Маша.\nЖду в 12:30 (у метро).\nКофе? Да, спасибо…', '“See you!”\nIt’s a date: 5–7 May.\n№ 12 / 25 %']};
  const {key,dimensions,read} = window.PocherkProfile;
  let profile = read();
  const history = [];
  let selected = 'Ш', group = 'ru', sampleGroup = 'ru', sample = 0, custom = false;
  const lastSelected = {ru:'Ш',latin:'A',digits:'7',signs:'?'};
  function save() {
    try {
      (window.frameElement?.plotteryStorage ?? localStorage).setItem(key, JSON.stringify(profile));
      $('local-status').textContent = profile.review?.status==='confirmed' ? 'Профиль подтверждён и сохранён' : 'Сохранено в браузере';
    }
    catch { $('local-status').textContent = 'Сохранено на время сеанса'; }
  }
  function remember(snapshot) {
    history.push(snapshot);
    if (history.length > 60) history.shift();
  }
  function change(edit) {
    const before = JSON.stringify(profile);
    delete profile.review;
    edit(); remember(before); save(); draw();
  }
  function choose(i) {
    change(() => {
      const values = profile.forms[selected] || [];
      const next = values.includes(i) ? values.filter(k => k !== i) : [...values, i].sort();
      if (next.length) profile.forms[selected] = next;
      else delete profile.forms[selected];
    });
  }
  function select(c) {
    const target = Object.keys(groups).find(k=>groups[k].includes(c));
    if (!target) return;
    group = target; selected = c; lastSelected[group] = c; draw();
  }
  function pressed(el, yes) { el.setAttribute('aria-pressed', String(yes)); }
  function currentText() { return custom ? $('custom-text').value : samples[sampleGroup][sample]; }
  function drawPaper() {
    const result = render(currentText(), window.PocherkStrokes.forProfile(profile), {paper:true,wrap:true,interactive:true});
    $('paper').replaceChildren(result.page);
    $('unsupported').hidden = !result.absent.size;
    $('unsupported').textContent = 'Пока нет начертаний для символов: ' + [...result.absent].join(' ');
    $('download').disabled = !!result.absent.size || !currentText().trim();
    $('text-editor').hidden = !custom;
    $('cycle').hidden = custom;
    pressed($('sample-mode'), !custom); pressed($('custom-mode'), custom);
  }
  function cardImage(i) {
    const frame = svg('svg',{viewBox:'0 0 150 105', 'aria-hidden':true});
    const force = {[selected]:i};
    const hand = window.PocherkStrokes.forProfile(profile);
    const single = render(selected, hand, {force}).page;
    const word = render(examples[selected], hand, {force}).page;
    for (const [image,y,h] of [[single,3,58],[word,59,40]]) {
      image.setAttribute('x','8'); image.setAttribute('y',y);
      image.setAttribute('width','134'); image.setAttribute('height',h);
      image.removeAttribute('class');
      frame.append(image);
    }
    return frame;
  }
  function fitIsolatedForms() {
    // Use one scale for both cards, including small marks such as a comma.
    const previews = [...$('cards').querySelectorAll('.form-card > svg > svg:first-child')];
    const boxes = previews.map(preview => preview.firstElementChild.getBBox());
    const left = Math.min(...boxes.map(b=>b.x)) - 3;
    const top = Math.min(...boxes.map(b=>b.y)) - 3;
    const width = Math.max(...boxes.map(b=>b.x+b.width)) - left + 3;
    const height = Math.max(...boxes.map(b=>b.y+b.height)) - top + 3;
    const padding = Math.max(0, (16-height)/2);
    for (const preview of previews) preview.setAttribute('viewBox',[left,top-padding,width,height+2*padding].join(' '));
  }
  function draw() {
    const upper = selected === selected.toUpperCase();
    const hasCase = group==='ru' || group==='latin';
    for (const button of $('groups').children) pressed(button, button.dataset.group===group);
    $('cases').hidden=!hasCase;
    pressed($('upper'), upper); pressed($('lower'), !upper);
    const characters = groups[group];
    const count = characters.filter(c=>Object.hasOwn(profile.forms,c)).length;
    $('count').textContent = count + ' из ' + characters.length;
    $('progress-fill').style.width = (100 * count / characters.length) + '%';
    $('question').textContent = 'Как вы пишете «' + selected + '»?';
    $('alphabet').replaceChildren(...characters.filter(c => !hasCase || (c === c.toUpperCase()) === upper).map(c => {
      const button = document.createElement('button');
      button.textContent = c; button.dataset.char = c; pressed(button, c === selected);
      if (Object.hasOwn(profile.forms, c)) button.classList.add('touched');
      button.setAttribute('aria-label','Символ ' + c);
      return button;
    }));
    const both = profile.forms[selected];
    $('form-hint').textContent = both === null
      ? 'Формы не хватает. На листе пока базовое начертание.'
      : 'Можно выбрать несколько форм.';
    const names = formNames(selected);
    $('cards').replaceChildren(...names.map((name,i) => {
      const button = document.createElement('button');
      button.className = 'form-card'; button.dataset.index = String(i); pressed(button, !!both?.includes(i));
      const tag = document.createElement('span'); tag.className = 'tag'; tag.textContent = name;
      const mark = document.createElement('span'); mark.className = 'mark'; mark.setAttribute('aria-hidden','true'); mark.textContent='✓';
      button.append(cardImage(i),tag,mark);
      return button;
    }));
    fitIsolatedForms();
    pressed($('missing'), both === null);
    $('next').textContent = count === characters.length ? 'Посмотреть профиль' : hasCase ? 'Следующая буква' : 'Следующий символ';
    $('undo-btn').disabled = !history.length;
    $('slant').value = profile.slant; $('slant-val').value = profile.slant + '°';
    $('joins').value = profile.joins; $('joins-val').value = profile.joins + '%';
    $('roughness').value = profile.roughness; $('roughness-val').value = profile.roughness + '%';
    $('spacing').value = profile.spacing; $('spacing-val').value = profile.spacing + '%';
    $('size').value = profile.size; $('size-val').value = profile.size + '%';
    drawPaper();
  }
  function formNames(c) {
    return library[c].map((_,i)=>window.PocherkPriority[c] && i<2 ? ['Прописная','Полупечатная'][i] : 'Форма '+'АБВ'[i]);
  }
  function showProfile() {
    const chosen = letters.filter(c => Object.hasOwn(profile.forms,c));
    $('profile-summary').textContent = chosen.length
      ? 'Разобрано ' + chosen.length + ' из ' + letters.length + '. Нажмите на символ, чтобы изменить выбор.'
      : 'Выберите начертание в мастерской. Здесь появятся ваши формы.';
    if (profile.family) {
      const familyName = window.PocherkPen.families[profile.family].name;
      const status = profile.review?.status==='confirmed' ? 'Подтверждён на новом тексте.' : 'Можно продолжить настройку.';
      $('profile-summary').textContent = familyName + '. ' + status + ' Выбрано символов: ' + chosen.length + '.';
    }
    $('profile-list').replaceChildren(...chosen.map(c => {
      const b = document.createElement('button'), status = document.createElement('span');
      const v = profile.forms[c];
      status.textContent = v === null ? 'Нет подходящей формы' : v.map(i=>formNames(c)[i]).join(', ');
      b.textContent=c; b.append(status); b.onclick=()=>{select(c); $('profile').close();}; return b;
    }));
    $('profile').showModal();
  }
  $('groups').onclick = e => {
    const button=e.target.closest('[data-group]');
    if (!button) return;
    sampleGroup=button.dataset.group; sample=0;
    select(lastSelected[sampleGroup]);
  };
  $('alphabet').onclick = e => { const b = e.target.closest('[data-char]'); if (b) {select(b.dataset.char); $('alphabet').querySelector('[aria-pressed=true]').focus();} };
  $('cards').onclick = e => { const b = e.target.closest('[data-index]'); if (b) {choose(+b.dataset.index); $('cards').children[+b.dataset.index].focus();} };
  $('paper').onclick = e => {const g=e.target.closest('[data-letter]'); if (g) {select(g.dataset.letter); $('cards').firstElementChild.focus();}};
  $('missing').onclick = () => change(() => {
    if (profile.forms[selected] === null) delete profile.forms[selected];
    else profile.forms[selected] = null;
  });
  $('upper').onclick=()=>select(selected.toUpperCase()); $('lower').onclick=()=>select(selected.toLowerCase());
  $('next').onclick=()=>{
    const characters = groups[group];
    for (let offset=1; offset<=characters.length; offset++) {
      const c = characters[(characters.indexOf(selected)+offset)%characters.length];
      if (c !== selected && !Object.hasOwn(profile.forms,c)) {select(c); return;}
    }
    showProfile();
  };
  $('profile-tab').onclick = showProfile;
  $('work-tab').onclick = () => { $('workshop').scrollIntoView({block:'start'}); $('groups').querySelector('[aria-pressed=true]').focus({preventScroll:true}); };
  $('continue').onclick = $('close-profile').onclick = () => $('profile').close();
  $('undo-btn').onclick=()=>{ if (history.length) {profile=JSON.parse(history.pop()); save(); draw();} };
  for (const name of dimensions) {
    let before = null;
    $(name).oninput = () => {
      before ??= JSON.stringify(profile);
      delete profile.review;
      if (!profile.locked.includes(name)) profile.locked.push(name);
      profile[name] = +$(name).value; draw();
    };
    $(name).onchange = () => { if (before) {remember(before); before=null; save(); draw();} };
  }
  $('rewrite').onclick = () => change(() => {profile.seed = (Math.imul(profile.seed,1664525)+1013904223)>>>0;});
  $('cycle').onclick = () => {sample = (sample + 1) % samples[sampleGroup].length; drawPaper();};
  $('custom-mode').onclick = () => {
    if (!custom && !$('custom-text').dataset.edited) $('custom-text').value = currentText();
    custom=true; drawPaper(); $('custom-text').focus();
  };
  $('sample-mode').onclick = () => {custom=false; drawPaper();};
  $('custom-text').oninput = () => { $('custom-text').dataset.edited='true'; drawPaper(); };
  $('notebook').addEventListener('close',drawPaper);
  $('download').onclick = () => window.PocherkPen.download(currentText(),window.PocherkStrokes.forProfile(profile));
  $('start-guide').onclick = () => window.PocherkGuide.start({
    profile, examples, formNames, language:group==='latin'?'en':'ru',
    apply(draft) {
      change(()=>{profile=draft;});
    },
  });
  draw();
  if (location.hash==='#guide') $('start-guide').click();
})();
