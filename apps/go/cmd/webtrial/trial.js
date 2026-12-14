'use strict'

// The worker owns the protocol. Only the window can ask the user for a port.
async function bootstrap(event) {
  try {
    const gzip = Uint8Array.from(atob(event.data), c => c.charCodeAt(0))
    const source = new Blob([gzip]).stream().pipeThrough(new DecompressionStream('gzip'))
    const go = new Go()
    const { instance } = await WebAssembly.instantiate(await new Response(source).arrayBuffer(), go.importObject)
    await go.run(instance)
    throw Error('Модуль печати остановился')
  } catch (err) {
    postMessage({ error: err.message })
  }
}

const $ = id => document.getElementById(id)
const label = document.querySelector('label')
const input = document.querySelector('input')
const bar = document.querySelector('progress')
const encode = text => new TextEncoder().encode(text)
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
let session

function show(step, title, hint, canLeave = false) {
  $('step').textContent = step
  $('title').textContent = title
  $('hint').textContent = hint
  $('actions').replaceChildren()
  $('leave').hidden = !canLeave
  label.hidden = bar.hidden = $('alert').hidden = true
}

function button(text, fn, guard = false) {
  const b = document.createElement('button')
  b.textContent = text
  if (guard) {
    b.disabled = true
    setTimeout(() => { b.disabled = false }, 650)
  }
  b.onclick = e => {
    if (b.isConnected && (!guard || e.detail < 2)) fn()
  }
  $('actions').append(b)
  return b
}

function distance(name, max, initial, text, action) {
  label.hidden = false
  label.firstElementChild.textContent = name + ', мм'
  input.max = max
  input.value = initial
  button(text, () => {
    if (input.reportValidity()) action(input.valueAsNumber)
  }, true)
}

function start() {
  if (!isSecureContext || !navigator.serial?.requestPort || !window.DecompressionStream) {
    show('Нет доступа к USB', 'Откройте файл в Chrome или Edge', 'Нужен современный браузер на компьютере с поддержкой Web Serial. Откройте HTML отдельной вкладкой.')
    return
  }
  show('Шаг 1 из 5', 'Подключите BtWriter', 'Закройте студию и другие программы, занявшие порт. Поднимите ручку и установите каретку у правого верхнего упора. Подготовьте черновой A4.\n\nВыберите только порт своего плоттера. Сначала проверим контроллер без движения.')
  button('Выбрать USB-порт', connect)
}

function next(c, s) {
  const send = (action, value) => command(c, action, value)
  const parked = s.bound && !s.down && s.x === 200 && s.y === 30
  switch (s.phase) {
    case 'connect':
      show('Шаг 2 из 5', 'Ручка у правого верхнего упора?', 'Проверьте это глазами. Кончик должен быть над столом. Если положение другое, отключитесь и начните заново. После подтверждения не двигайте каретку вручную.', true)
      button('Да, запомнить положение', () => send('bind'), true)
      break
    case 'manual':
      show('Шаг 3 из 5', 'Проверим направление подъёма', 'Уберите бумагу. Освободите ход по вертикали в обе стороны. Ручка сделает короткое движение и вернётся. Посмотрите, куда она пошла сначала.', true)
      distance('Ход', 5, 1.5, 'Проверить подъём', n => send('lift', -n))
      break
    case 'lift':
      show('Шаг 3 из 5', 'Ручка сначала поднялась?', 'Если она пошла вниз, проверьте обратное направление. Если ручка задела стол или не двигалась, отключитесь и проверьте крепление.', true)
      button('Да, поднялась', () => send('confirm'), true)
      button('Проверить наоборот', () => send('lift', -s.liftTrial), true)
      break
    case 'setup':
      show('Шаг 4 из 5', 'Нарисуем пробный кружок', 'A4 вертикально от левого верхнего угла сетки. Проверьте свободный ход до зоны пробы и парковки без зажимов. Ограничения хода из студии здесь не действуют.\n\nВведите измеренное расстояние от исходной высоты кончика до бумаги. Если оно неизвестно, вернитесь в студию для калибровки.', true)
      distance('До бумаги', 10, '', 'Нарисовать кружок', n => send('circle', n))
      break
    case 'contact':
      if (!parked) return finish(c, 'error', 'Парковка после пробы не подтверждена.')
      show('Шаг 5 из 5', 'Кружок замкнулся без нажима?', 'Касание ' + c.depth + ' мм. Проверьте след в 95 мм от левого и 100 мм от верхнего края листа. Если след ровный, напечатаем «ОК» справа и вернём ручку в парковку.', true)
      button('Кружок ровный · Печатать ОК', () => send('print'), true)
      button('Изменить касание', () => next(c, { phase: 'setup' }))
      break
    case 'print':
      if (parked && s.sent === 3 && s.totalMoves > 0 && s.acceptedMoves === s.totalMoves) {
        return finish(c, 'ok', 'Контроллер подтвердил парковку. Сравните кружок и надпись на листе с образцом.')
      }
      return finish(c, 'error', 'Печать или парковка не подтверждена.')
    default:
      return finish(c, /stopped$/i.test(s.phase) ? 'stopped' : 'error', s.message)
  }
}

function command(c, action, value = 0) {
  if (c !== session || c.closed || c.pending) return
  const title = {
    connect: 'Проверяем BtWriter…', bind: 'Проверяем координаты…', lift: 'Наблюдайте за ручкой',
    confirm: 'Сверяем высоту…', circle: 'Рисуем кружок…', print: 'Печатаем «ОК»…'
  }
  c.moving = ['circle', 'print', 'lift'].includes(action)
  c.pending = true
  if (action === 'circle') c.depth = value
  show('USB · BtWriter', title[action], c.moving ? 'Дождитесь подтверждения от контроллера.' : 'Проверка без движения.')
  bar.hidden = false
  bar.removeAttribute('value')
  if (c.moving) {
    const stop = button('Остановить', () => {
      stop.disabled = true
      c.stopping = true
      $('title').textContent = 'Проверяем остановку…'
      c.worker.postMessage({ kind: 'action', action: 'stop', value: 0 })
    })
    stop.id = 'stop'
  }
  c.worker.postMessage({ kind: 'action', action, value })
}

async function receive(c, m) {
  if (c.closed) return
  if (m.error) return finish(c, 'error', m.error)
  if (m.ready) {
    clearTimeout(c.timer)
    readPort(c)
    command(c, 'connect')
  } else if (typeof m.write === 'string') {
    try {
      const timer = setTimeout(() => finish(c, 'error', 'Нет ответа от USB при записи.'), 1900)
      try {
        await c.writer.write(encode(m.write))
      } finally {
        clearTimeout(timer)
      }
      if (!c.closed) c.worker.postMessage({ kind: 'sent', ok: true })
    } catch (err) {
      finish(c, 'error', 'Ошибка записи USB. ' + err.message)
    }
  } else if (m.state) {
    const s = JSON.parse(m.state)
    if (!c.pending || s.run <= c.lastRun) return
    $('log').textContent = s.operationLog || s.message
    if (s.busy) {
      if (s.totalMoves > 0) {
        bar.max = s.totalMoves
        bar.value = s.acceptedMoves
        if (s.returning && !c.stopping) $('title').textContent = 'Возвращаем ручку…'
      }
      return
    }
    c.lastRun = s.run
    c.pending = c.moving = false
    if (c.stopping && s.phase !== 'error' && !/stopped$/i.test(s.phase)) {
      return finish(c, 'stopped', 'Команда завершилась до остановки. Проверьте положение ручки.')
    }
    next(c, s)
  }
}

async function readPort(c) {
  try {
    while (!c.closed) {
      const { value, done } = await c.reader.read()
      if (done) throw Error('Порт закрылся.')
      if (!c.closed) c.worker.postMessage({ kind: 'bytes', bytes: value })
    }
  } catch (err) {
    finish(c, 'error', 'Потеряна связь по USB. ' + err.message)
  }
}

async function connect() {
  if (session) return
  const c = session = { lastRun: 0 }
  $('log').textContent = ''
  show('USB', 'Выберите BtWriter', 'Ожидаем разрешение браузера…')
  try {
    c.port = await navigator.serial.requestPort()
    show('USB', 'Открываем порт…', 'Подготавливаем локальный модуль печати.')
    await c.port.open({ baudRate: 115200, dataBits: 8, stopBits: 1, parity: 'none', flowControl: 'none' })
    c.open = true
    await c.port.setSignals({ dataTerminalReady: false, requestToSend: false })
    await delay(1000)
    c.reader = c.port.readable.getReader()
    c.writer = c.port.writable.getWriter()
    const source = JSON.parse($('runtime').textContent) + '\nself.onmessage = ' + bootstrap.toString()
    c.url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
    c.worker = new Worker(c.url)
    const fail = err => finish(c, 'error', err.message || 'Ошибка модуля печати.')
    c.worker.onerror = fail
    c.worker.onmessage = e => receive(c, e.data).catch(fail)
    c.timer = setTimeout(() => fail(Error('Модуль печати не ответил.')), 15000)
    c.worker.postMessage($('binary').textContent)
  } catch (err) {
    if (!c.port && err.name === 'NotFoundError') {
      session = null
      return start()
    }
    finish(c, 'error', 'Проверьте подключение и закройте программы, занявшие порт. ' + err.message)
  }
}

function hold(c) {
  if (c.moving && c.writer) return c.writer.write(encode('!')).catch(() => {})
}

async function finish(c, result, message) {
  if (c.closed) return
  c.closed = true
  clearTimeout(c.timer)
  c.worker?.terminate()
  if (c.url) URL.revokeObjectURL(c.url)
  const titles = { ok: 'Печать завершена', error: 'Проба прервана', stopped: 'Проба остановлена', leave: 'Сеанс завершён' }
  show('BtWriter', titles[result], result === 'error' ? 'Проверьте плоттер и дождитесь полной остановки. Положение нужно подтвердить заново.' : message)
  if (result === 'error') {
    $('alert').hidden = false
    $('alert').textContent = message || 'Нет подтверждения от плоттера.'
  }
  const cleanup = async () => {
    await hold(c)
    await c.reader?.cancel().catch(() => {})
    c.reader?.releaseLock()
    c.writer?.releaseLock()
    if (c.open) await c.port.close()
  }
  const closed = await Promise.race([cleanup().then(() => true, () => false), delay(4000).then(() => false)])
  if (!closed) {
    $('hint').textContent += '\nЗакрытие порта не подтверждено. Проверьте устройство и закройте вкладку.'
    return
  }
  session = null
  button('Начать заново', start)
}

$('leave').onclick = () => {
  if (session && !session.pending) finish(session, 'leave', 'Настройки этой пробы сброшены.')
}
window.addEventListener('beforeunload', event => {
  if (session?.moving) {
    event.preventDefault()
    event.returnValue = true
  }
})
window.addEventListener('pagehide', () => {
  if (session) finish(session, 'error', 'Страница закрыта во время сеанса.')
})
start()
