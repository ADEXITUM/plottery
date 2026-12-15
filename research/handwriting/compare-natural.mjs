// node research/handwriting/compare-natural.mjs [report.html]
import {readFile, writeFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const app = new URL('../../apps/vue/', import.meta.url)
const require = createRequire(new URL('package.json', app))
const {chromium} = require('playwright-core')
const {build} = require('esbuild')
const output = resolve(process.argv[2] ?? join(tmpdir(), 'plottery-variation.html'))
const diary = await readFile(new URL('long-texts/survey-notes.txt', import.meta.url), 'utf8')
const text = diary.trim().split(/\r?\n\s*\r?\n/).slice(1, 4).join('\n').normalize('NFC')
const repeats = ['молоко', 'тетрадь', 'шишки', 'письмо'].map(word => Array(3).fill(word).join('   ')).join('\n')

// Use the same library imports, in the same order, as the studio.
const bundle = await build({
  stdin: {
    resolveDir: fileURLToPath(app),
    contents: "export {engine} from './src/handwriting/engine.ts'; export {inkStrokes} from './src/plotter/sheet-job.ts'"
  },
  bundle: true, write: false, globalName: 'studio'
})

function compare({text, repeats}) {
  const {engine, inkStrokes} = window.studio
  const scale = .18
  const hand = engine.withFamily({locked: [], forms: {}, seed: 1729}, 'round')
  const mean = xs => xs.reduce((a,b) => a+b, 0) / xs.length
  const deviation = xs => {
    const center = mean(xs)
    return Math.sqrt(mean(xs.map(x => (x-center)**2)))
  }
  function points(path) {
    const length = path.getTotalLength()
    return Array.from({length: 17}, (_,i) => path.getPointAtLength(length*i/16))
  }
  function bend(path) {
    const samples = points(path)
    const a = samples[0], b = samples.at(-1)
    const dx = b.x-a.x, dy = b.y-a.y
    return Math.max(...samples.map(p => Math.abs(dx*(p.y-a.y)-dy*(p.x-a.x)))) / Math.hypot(dx,dy)
  }
  // At each fractional arc length, measure dispersion around the mean point.
  function spread(samples) {
    const variance = samples[0].map((_,i) =>
      deviation(samples.map(s => s[i].x))**2 + deviation(samples.map(s => s[i].y))**2)
    return scale * Math.sqrt(mean(variance))
  }
  function overlay(groups) {
    const strip = engine.svg('svg', {viewBox: '0 0 240 54', 'aria-label': 'о а и т д'})
    const scatter = {}, local = []
    for (const [index, char] of [...'оаитд'].entries()) {
      const copies = groups.filter(g => g.dataset.letter === char).slice(0, 16)
      if (copies.length !== 16) throw Error('Недостаточно повторов «' + char + '»')
      const samples = copies.map(g => points(g.querySelector('path')))
      local.push(spread(samples))
      scatter[char] = spread(copies.map((g,i) => {
        const matrix = DOMMatrix.fromMatrix(g.transform.baseVal.getItem(0).matrix)
        matrix.e = matrix.f = 0
        const copy = g.cloneNode(true)
        copy.setAttribute('transform', `translate(${index*48+8} 34) ${matrix}`)
        strip.append(copy)
        return samples[i].map(p => matrix.transformPoint(p))
      }))
    }
    return {strip: strip.outerHTML, scatter: {...scatter, local: mean(local)}}
  }
  function sample(settings) {
    const profile = {...hand, ...settings}
    const {page, absent} = engine.render(text, profile, {interactive: true, paper: true, wrap: true, width: 1040})
    if (absent.size) throw Error('Нет знаков ' + [...absent].join(' '))
    document.body.append(page)
    const flow = page.lastElementChild
    flow.querySelectorAll('title,rect').forEach(node => node.remove())
    const groups = [...flow.querySelectorAll('.letter-hit[data-letter]')]
    const {strip, scatter} = overlay(groups)
    const joins = [...flow.querySelectorAll('[data-pen-join]')]
    const bends = joins.map(bend)
    // Keep the paper ruling out of the plotter strokes.
    flow.setAttribute('transform', `scale(${scale})`)
    const strokes = inkStrokes(flow)
    flow.removeAttribute('transform')
    page.remove()
    const words = engine.render(repeats, profile, {lineHeight: 54}).page
    const metrics = {
      joins: joins.length,
      lifts: strokes.length-1,
      hyphens: flow.querySelectorAll('[data-line-hyphen]').length,
      bend: mean(bends)*scale,
      straight: bends.filter(b => b < .01).length,
      ...scatter
    }
    if (!Object.values(metrics).every(Number.isFinite)) throw Error('Некорректная геометрия')
    return {page: page.outerHTML, words, strip, metrics}
  }
  const versions = [
    sample({roughness: 0, rhythm: 0, flourish: 0}),
    sample({roughness: 18, rhythm: 55, flourish: 55}),
  ]
  if (versions[0].words.outerHTML === versions[1].words.outerHTML) throw Error('Образцы совпали')
  const width = Math.max(...versions.map(v => v.words.viewBox.baseVal.width))
  return versions.map(v => {
    v.words.viewBox.baseVal.width = width
    return {...v, words: v.words.outerHTML}
  })
}

const browser = await chromium.launch({channel: process.env.CHROME_CHANNEL ?? 'chrome'})
try {
  const page = await browser.newPage()
  await page.addScriptTag({content: bundle.outputFiles[0].text})
  const versions = await page.evaluate(compare, {text, repeats})
  const labels = ['Три шкалы на нуле', 'Обычные настройки']
  const columns = key => versions.map((v,i) => `<figure><figcaption>${labels[i]}</figcaption>${v[key]}</figure>`).join('')
  const rows = {
    joins: 'Соединений', lifts: 'Отрывов между штрихами', hyphens: 'Знаков переноса',
    bend: 'Средний изгиб соединения, мм', straight: 'Почти прямых соединений',
    ...Object.fromEntries([...'оаитд'].map(c => [c, `Разброс формы «${c}», мм`])),
    local: 'Средний разброс пяти букв без изменения масштаба и наклона, мм'
  }
  const table = Object.entries(rows).map(([key,label]) => {
    const cells = versions.map(v => `<td>${v.metrics[key].toLocaleString('ru-RU', {maximumFractionDigits: 3})}</td>`)
    return `<tr><th>${label}</th>${cells.join('')}</tr>`
  }).join('')
  const html = `<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Plottery · Сравнение почерка</title>
<style>
body {max-width:2100px;margin:auto;padding:1.5vw;background:#eef1f4;color:#1a3152;font:16px/1.45 system-ui}
h1,h2,p {margin:.6em 0}
section {display:grid;grid-template-columns:1fr 1fr;gap:1vw}
figure {margin:0;background:white;border-radius:8px}
figcaption {padding:.6em 1em;font-weight:600}
svg {display:block;width:100%}
section.overlays svg {stroke:#254783;stroke-width:.56;stroke-opacity:.23;fill:none}
table {width:100%;background:white;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td {text-align:right;border-bottom:1px solid #dbe2ed;padding:.35em 1em}
th:first-child {text-align:left;font-weight:500}
label {position:sticky;top:0;background:#eef1f4;display:block;padding:.55em 0;cursor:pointer}
body:has(input:checked) [data-pen-join] {stroke:#c33714}
.diary {scroll-margin-top:45px}
.diary figcaption {position:sticky;top:42px;background:white}
@media(max-width:840px){section{grid-template-columns:1fr}}
</style>
<h1>Связный округлый почерк</h1>
<p>Одна библиотечная форма каждой буквы. Seed 1729, связность 95 %. В первом образце неровность, ритм строки и размах соединений выставлены на ноль. Во втором они равны 18, 55 и 55 %.</p>
<label><input type="checkbox"> Выделить соединения цветом</label>
<section>${columns('words')}</section>
<h2>Что меняется в одинаковых буквах</h2>
<p>Первые 16 вхождений каждой буквы из дневника совмещены по началу координат. Масштаб и наклон сохранены.</p>
<section class="overlays">${columns('strip')}</section>
<h2>Три абзаца полевого дневника</h2>
<table><thead><tr><th>Показатель</th><th>${labels[0]}</th><th>${labels[1]}</th></tr></thead><tbody>${table}</tbody></table>
<p>Расчёт по SVG при масштабе 0,18 мм на единицу. Отрывы считаются по штрихам inkStrokes без финального подъёма. Контрольные повторы в таблицу не входят.</p>
<p>Изгиб каждой связки оценивается по наибольшему отклонению от хорды в 17 точках с равным шагом по длине. Почти прямыми считаются связки с отклонением менее 0,01 единицы SVG. Разброс буквы показывает среднеквадратичное расстояние до средней линии первого штриха в тех же 17 долях длины.</p>
<details><summary>Текст из survey-notes.txt · ${text.length} знаков</summary><p>${text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('\n','<br>')}</p></details>
<section class="diary">${columns('page')}</section></html>`
  await writeFile(output, html)
  console.table(versions.map((v,i) => ({settings: labels[i], ...v.metrics})))
  console.log(output)
} finally {
  await browser.close()
}
