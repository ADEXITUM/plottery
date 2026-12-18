// Local design study. The real studio, USB, storage, AI and billing are never called.
const byId = id => document.getElementById(id)
const excerpt = byId('excerpt'), pen = window.PocherkPen
const examples = [excerpt.value,
  'План на неделю\n1. Разобрать записи.\n2. Подготовить схемы.\n3. Повторить термины.',
  'Привет, Маша!\nВ субботу у нас выставка. Буду ждать тебя у входа в четыре часа.']
let example = 0, family = 'round', duration = 30, access = 0, frame = 0
let original
const statusText = text => { byId('message').textContent = text }
const selection = (key, value) => {
  for (const button of document.querySelectorAll('[data-' + key + ']'))
    button.setAttribute('aria-pressed', String(button.dataset[key] === String(value)))
}
function route() {
  const partner = location.hash === '#partners'
  for (const id of ['dealer','custom','partnerNext']) byId(id).hidden = !partner
  for (const id of ['intro','userNext']) byId(id).hidden = partner
  for (const link of document.querySelectorAll('nav a')) {
    if (link.hash === (partner ? '#partners' : '#try')) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  }
  byId('badge').textContent = partner ? (byId('model').value.trim() || 'Модель') + ' · пример' : 'Тетрадная линейка'
}
function render() {
  cancelAnimationFrame(frame)
  frame = 0
  const text = excerpt.value, size = Number(byId('size').value)
  byId('count').textContent = text.length + ' / 250'
  byId('value').textContent = size + '%'
  const hand = pen.withFamily({forms:{},locked:[],seed:39}, family)
  const {page, absent} = pen.render(text, {...hand,size}, {paper:true, wrap:true, width:740})
  byId('paper').replaceChildren(page)
  original = new XMLSerializer().serializeToString(page)
  byId('save').disabled = byId('play').disabled = !text.trim() || absent.size > 0
  byId('play').textContent = '▷ Показать движение пера'
  statusText(absent.size ? 'Замени знаки без начертания — ' + [...absent].join(' ') :
    text.trim() ? 'Живой образец почерка · SVG без водяного знака' : 'Введи текст или выбери пример')
}
function play() {
  if (frame) { render(); return }
  const lines = [...document.querySelectorAll('#paper svg > g:last-child path')]
  if (!lines.length) return
  const lengths = lines.map(path => path.getTotalLength())
  const total = lengths.reduce((a,b) => a+b,0)
  lines.forEach((path,i) => {
    path.style.strokeDasharray = String(lengths[i])
    path.style.strokeDashoffset = String(lengths[i])
  })
  let index = 0, position = 0
  const start = performance.now()
  byId('play').textContent = 'Остановить показ'
  statusText('Ускоренный показ штрихов · время условное')
  function draw(now) {
    const target = total * Math.min(1, (now-start)/4200)
    while (index < lines.length && position+lengths[index] <= target) {
      lines[index].style.strokeDashoffset = '0'
      position += lengths[index++]
    }
    if (index === lines.length) { render(); statusText('Образец готов. Можно сменить почерк или сохранить SVG.'); return }
    lines[index].style.strokeDashoffset = String(lengths[index] - target + position)
    frame = requestAnimationFrame(draw)
  }
  frame = requestAnimationFrame(draw)
}
function download(name, content, type) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content],{type}))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1500)
}
function brief() {
  download('Plottery-pilot.txt',[
    'Plottery / Заявка на проверку одной ревизии', 'Модель — ' + byId('model').value.trim(),
    'Производитель, ссылка на устройство и ревизия платы — ', 'Версия прошивки и протокол — ',
    'ОС, подключение, драйвер — ', 'Рабочее поле, ноль, подъём пера — ',
    'Документация и тестовый образец — ', 'Три частых обращения покупателей — ',
    'Какой результат требуется на бумаге — ', 'Контакт технического специалиста — ',
    'Не указывайте пароли, личные документы и серийные номера клиентов.',
    'Файл сохранён локально. Заявка никуда не отправлялась.'
  ].join('\r\n'),'text/plain;charset=utf-8')
}
function choose(days) {
  duration = days
  selection('days', days)
  byId('terms').textContent = days === 30 ? 'Один платёж 390 ₽ за 30 дней.' :
    'Один платёж 1 190 ₽ за 150 дней. Экономия 760 ₽ по сравнению с пятью покупками по 30 дней.'
}
function displayAccess() {
  byId('series').textContent = access ? 'Разворот · Pro в демо' : 'Печать разворота · Pro'
  byId('period').textContent = 'Выбран пример доступа на ' + access + ' дней. После окончания можно продолжить по одной странице.'
}
for (const b of document.querySelectorAll('[data-family]')) b.onclick = () => {
  family = b.dataset.family
  selection('family', family)
  render()
}
for (const b of document.querySelectorAll('[data-days]')) b.onclick = () => choose(Number(b.dataset.days))
for (const b of document.querySelectorAll('[data-modal]')) b.onclick = () => byId(b.dataset.modal).showModal()
byId('example').onclick = () => { excerpt.value = examples[++example % examples.length]; render() }
byId('test').onclick = () => {
  byId('models').close()
  if (byId('play').disabled) { excerpt.focus(); return }
  byId('paper').scrollIntoView({block:'center'})
  render()
  play()
}
byId('series').onclick = () => byId(access ? 'active' : 'plans').showModal()
byId('activate').onclick = () => {
  access = duration
  displayAccess()
  byId('plans').close()
  byId('active').showModal()
}
byId('reset').onclick = () => { access = 0; displayAccess(); byId('active').close() }
byId('stay').onclick = () => byId('plans').close()
byId('request').onclick = byId('briefDownload').onclick = brief
byId('model').oninput = window.onhashchange = route
byId('play').onclick = play
byId('save').onclick = () => download('Plottery.svg',original,'image/svg+xml;charset=utf-8')
excerpt.oninput = byId('size').oninput = render
route()
choose(30)
render()
