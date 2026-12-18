// Portable local preview. Embed only the public handwriting runtime and demo assets.
import {readFile, mkdir, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const source = new URL('../research/ux/try-plottery.html', import.meta.url)
const output = new URL('../build/Plottery-demo.html', import.meta.url)
const prefix = '../../apps/vue/src/handwriting/runtime/'
const assets = await readFile(new URL('../apps/vue/src/handwriting/engine.ts', import.meta.url), 'utf8')
const runtime = new Set([...assets.matchAll(/^import '\.\/runtime\/([\w-]+\.js)'/gm)].map(m => prefix + m[1]))
let html = await readFile(source, 'utf8')
const css = await readFile(new URL('try-plottery.css', source), 'utf8')
html = html.replace('<link rel="stylesheet" href="try-plottery.css">', () => '<style>\n'+css+'\n</style>')
for (const [tag, path] of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  assert(path === 'try-plottery.js' || runtime.has(path), 'Unexpected dependency '+path)
  const script = await readFile(new URL(path, source), 'utf8')
  assert(!/<\/script/i.test(script))
  html = html.replace(tag, () => '<script>\n'+script+'\n</script>')
}
assert(!/<script[^>]+src=|<link[^>]+stylesheet/.test(html))
await mkdir(new URL('.', output), {recursive:true})
await writeFile(output, html)
console.log(fileURLToPath(output))
