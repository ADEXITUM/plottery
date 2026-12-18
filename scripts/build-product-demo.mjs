// Only the sample UI, three pre-rendered sheets and coordinates for one letter.
// Regenerate the fixtures separately with node scripts/render-demo-samples.mjs.
import {readFile, mkdir, writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
const source = new URL('../research/ux/try-plottery.html', import.meta.url)
const output = new URL('../build/Plottery-demo.html', import.meta.url)
let html = await readFile(source,'utf8')
const css = await readFile(new URL('try-plottery.css',source),'utf8')
html = html.replace('<link rel="stylesheet" href="try-plottery.css">',()=>'<style>\n'+css+'\n</style>')
for (const path of ['ink/positions.js','try-copy.js','try-plottery.js']) {
  const tag = '<script src="'+path+'"></script>'
  const script = await readFile(new URL(path,source),'utf8')
  assert(html.includes(tag) && !/<\/script/i.test(script))
  html = html.replace(tag,()=>'<script>\n'+script+'\n</script>')
}
for (const family of ['round','angular','tall']) {
  const path = 'ink/'+family+'.png'
  const png = await readFile(new URL(path,source))
  html = html.replace('src="'+path+'"','src="data:image/png;base64,'+png.toString('base64')+'"')
}
assert(!/<script[^>]+src=|<link[^>]+stylesheet|PocherkPen|PocherkStrokes|PLOTTERY_OPENROUTER_KEY|\.wasm|\.plottery\.json|\/api\/lecture/.test(html))
assert.equal(html.match(/src="/g)?.length,3)
assert.equal(html.match(/src="data:image\/png/g)?.length,3)
html = html.replace('<meta charset="utf-8">', `<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`)
await mkdir(new URL('.',output),{recursive:true})
await writeFile(output,html)
console.log(fileURLToPath(output))
