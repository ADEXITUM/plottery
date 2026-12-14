// Run from any directory. The result is a single offline HTML with the matching Go runtime.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const root = fileURLToPath(new URL('../', import.meta.url))
const cwd = join(root, 'apps/go')
const dir = mkdtempSync(join(tmpdir(), 'plottery-usb-'))
const read = path => readFileSync(path, 'utf8')
try {
  const env = { ...process.env, GOOS: 'js', GOARCH: 'wasm', CGO_ENABLED: '0' }
  const go = (...args) => execFileSync('go', args, { cwd, env, encoding: 'utf8' })
  const goroot = go('env', 'GOROOT').trim()
  const target = join(dir, 'trial.wasm')
  go('build', '-trimpath', '-ldflags=-s -w', '-o', target, './cmd/webtrial')
  const runtime = read(join(goroot, 'lib/wasm/wasm_exec.js'))
  const source = name => read(join(cwd, 'cmd/webtrial', name))
  const html = source('trial.html')
    .replace('/* SCRIPT */', () => source('trial.js'))
    .replace('/* TRANSPORT */', () => read(join(root,'apps/vue/src/plotter/serial.js')).replace(/^export /gm,''))
    .replace('__RUNTIME__', () => JSON.stringify(runtime).replaceAll('<', '\\u003c'))
    .replace('__WASM__', () => gzipSync(readFileSync(target), { level: 9 }).toString('base64'))
    .replace('GO_LICENSE', () => read(join(goroot, 'LICENSE')))
  mkdirSync(join(root, 'build'), { recursive: true })
  const path = join(root, 'build/Plottery-USB.html')
  writeFileSync(path, html)
  console.log(path, Buffer.byteLength(html), 'bytes')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
