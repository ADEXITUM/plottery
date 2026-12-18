// The public sample only composites three pre-rendered sheets and one temporary letter.
// It does not import the studio, handwriting engine, trace worker or device controller.
'use strict'
const $ = id => document.getElementById(id)
const all = selector => document.querySelectorAll(selector)
const paper = $('paper'), pad = $('signature'), trace = $('trace')
const ctx = paper.getContext('2d'), ink = pad.getContext('2d')
let family = 'round', days = 30, partner = false, lang = 'ru', t = copy.ru
let frame = 0, pointer = null, lines = [], used = 0, loading = false, failed = false
const highlight = (key, value) => {
  for (const el of all('[data-' + key + ']')) el.setAttribute('aria-pressed', String(el.dataset[key] === String(value)))
}

function letter(c) {
  c.lineCap = c.lineJoin = 'round'
  c.strokeStyle = '#253e7b'
  c.lineWidth = 1.9
  if (!lines.length) {
    c.stroke(new Path2D('M16 -15 C10 -25 1 -12 2 -4 S13 -1 16 -17 Q13 2 20 -2'))
    return
  }
  for (const line of lines) {
    c.beginPath()
    c.moveTo(...line[0])
    for (const p of line) c.lineTo(...p)
    if (line.length === 1) c.lineTo(line[0][0]+.05, line[0][1])
    c.stroke()
  }
}
function paint(progress = 1) {
  const img = $(family)
  $('print').disabled = $('play').disabled = !img.naturalWidth
  if (!img.naturalWidth) return
  ctx.setTransform(2,0,0,2,0,0)
  ctx.clearRect(0,0,510,265)
  ctx.save()
  if (progress < 1) {
    ctx.beginPath()
    for (let i=0;i<3;i++) ctx.rect(0,30+i*60,510*Math.max(0,Math.min(1,3*progress-i)),60)
    ctx.clip()
  }
  ctx.drawImage(img,0,0,510,img.naturalHeight/2)
  for (const matrix of positions[family]) {
    ctx.save()
    ctx.transform(...matrix)
    letter(ctx)
    ctx.restore()
  }
  ctx.restore()
}
function refresh() {
  cancelAnimationFrame(frame)
  frame = 0
  $('play').textContent = '▷ ' + t.play
  $('message').textContent = t.note
  $('drawHint').textContent = lines.length ? t.drawn : t.hint
  $('guide').hidden = lines.length > 0
  $('clear').disabled = !lines.length
  ink.resetTransform()
  ink.clearRect(0,0,pad.width,pad.height)
  ink.setTransform(9,0,0,9,77,220)
  if (lines.length) letter(ink)
  paint()
}
function sample(e) {
  const box = pad.getBoundingClientRect()
  const x = ((e.clientX-box.left)*pad.width/box.width - 77)/9
  const y = ((e.clientY-box.top)*pad.height/box.height - 220)/9
  return [Math.max(-2,Math.min(24,x)),Math.max(-24,Math.min(5,y))]
}
pad.onpointerdown = e => {
  if (e.button !== 0 || pointer !== null || lines.length >= 16) return
  pointer = e.pointerId
  pad.setPointerCapture(pointer)
  lines.push([sample(e)])
  refresh()
}
pad.onpointermove = e => {
  if (pointer !== e.pointerId || lines.at(-1).length >= 700) return
  lines.at(-1).push(sample(e))
  refresh()
}
pad.onlostpointercapture = () => {pointer = null}
$('clear').onclick = () => { lines = []; pointer = null; refresh() }
$('play').onclick = () => {
  if (frame) {refresh(); return}
  const start = performance.now()
  $('message').textContent = t.busy
  $('play').textContent = t.stop
  function tick(now) {
    const progress = Math.min(1, (now-start)/3500)
    paint(progress)
    if (progress < 1) frame = requestAnimationFrame(tick)
    else {refresh(); $('message').textContent = t.done}
  }
  frame = requestAnimationFrame(tick)
}

// Two low-resolution outline previews per open tab. This is UX, not an access control.
function imageState() {
  $('balance').textContent = used+' / 2'
  $('load').disabled = used >= 2 || loading
  $('imgStatus').textContent = loading ? t.loading : failed ? t.error : used >= 2 ? t.full : t.format+' '+used+' / 2'
}
$('load').onclick = () => $('file').click()
$('file').onchange = async e => {
  const file = e.target.files[0]
  e.target.value = ''
  if (!file || used >= 2 || loading) return
  loading = true
  failed = false
  imageState()
  let bitmap
  try {
    if (file.size > 5000000 || !['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error()
    bitmap = await createImageBitmap(file)
    const c = trace.getContext('2d'), w = trace.width, h = trace.height
    const scale = Math.min(w/bitmap.width,h/bitmap.height)
    const a = bitmap.width*scale, b = bitmap.height*scale
    c.fillStyle = 'white'
    c.fillRect(0,0,w,h)
    c.drawImage(bitmap,(w-a)/2,(h-b)/2,a,b)
    const source = c.getImageData(0,0,w,h).data
    const result = c.createImageData(w,h)
    const light = i => (source[i]+2*source[i+1]+source[i+2])/4
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const i = (y*w+x)*4
      const delta = (x===0 || y===0) ? 0 : Math.abs(light(i)-light(i-4))+Math.abs(light(i)-light(i-4*w))
      result.data.set(delta > 43 ? [33,61,123,255] : [255,255,255,255],i)
    }
    c.putImageData(result,0,0)
    trace.hidden = false
    used++
  } catch {failed = true}
  finally {bitmap?.close(); loading = false; imageState()}
}
function saveBrief() {
  const data = ['Plottery / '+t.brief, t.model+' — '+$('model').value.trim(), ...t.fields.map(f=>f+' — '), '',t.privacy]
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\uFEFF'+data.join('\r\n')],{type:'text/plain;charset=utf-8'}))
  link.download = 'Plottery-'+lang+'.txt'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),2000)
}
function choose(period) {
  days = period
  highlight('days', days)
  $('terms').textContent = days === 30 ? t.short : t.long
}
function badge() {
  $('badge').textContent = partner ? ($('model').value.trim() || t.model)+' · '+t.example : t.sample
}
const route = (dealer,locale) => (dealer ? '#partners' : '#try')+(locale==='ru' ? '' : '/'+locale)
function navigate() {
  const [,section,locale] = location.hash.match(/^#(try|partners)(?:\/(ru|en|zh))?$/) || []
  partner = section==='partners'
  lang = locale || 'ru'
  t = copy[lang]
  document.documentElement.lang = lang==='zh' ? 'zh-Hans' : lang
  $('language').value = lang
  document.title = 'Plottery · '+(partner ? t.partners : t.try)
  for (const node of all('[data-t]')) node.textContent = t[node.dataset.t]
  for (const button of all('dialog form button')) button.setAttribute('aria-label', t.close)
  $('brand').href = $('trial').href = route(false,lang)
  $('partnerLink').href = route(true,lang)
  for (const link of all('nav a')) {
    if (link.hash===route(partner,lang)) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  }
  const keys = ['kicker','lead','emphasis','description']
  const intro = partner ? t.dealer : t.student
  keys.forEach((id,i)=>$(id).textContent = intro[i])
  $('signature').setAttribute('aria-label', t.draw)
  paper.setAttribute('aria-label', t.alt)
  trace.setAttribute('aria-label', t.imgTitle)
  $('custom').hidden = $('partnerNext').hidden = !partner
  $('userNext').hidden = partner
  $('browserCheck').textContent = window.isSecureContext && 'serial' in navigator ? t.yes : t.no
  badge()
  choose(days)
  imageState()
  refresh()
}
for (const button of all('[data-family]')) button.onclick = () => {
  family = button.dataset.family
  highlight('family', family)
  refresh()
}
for (const button of all('[data-days]')) button.onclick = () => choose(Number(button.dataset.days))
for (const button of all('[data-modal]')) button.onclick = () => {
  button.closest('dialog')?.close()
  $(button.dataset.modal).showModal()
}
for (const button of all('[data-dismiss]')) button.onclick = () => button.closest('dialog').close()
$('language').onchange = e => {location.hash=route(/^#partners(\/|$)/.test(location.hash),e.target.value)}
$('model').oninput = badge
$('request').onclick = $('briefDownload').onclick = saveBrief
$('print').onclick = () => { refresh(); window.print() }
window.onbeforeprint = refresh
window.onhashchange = navigate
for (const key of Object.keys(positions)) $(key).onload = () => { if (key===family) refresh() }
navigate()
