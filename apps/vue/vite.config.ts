import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import {cpSync} from 'node:fs'
import {resolve} from 'node:path'
import {desktopPrintPlugin} from './dev/desktop-print.mjs'

const handwriting = resolve('../../research/handwriting')
const scenarios = resolve('../../tests/plotter/scenarios.js')

export default defineConfig({
  // Keep the browser experiments available without serving the entire repository.
  resolve: {alias: {'/research/handwriting': handwriting, '/tests/plotter/scenarios.js': scenarios}},
  server: {fs: {allow: ['.', '../go/internal/sheet/bed-model.json', handwriting, scenarios]}},
  plugins: [vue(),desktopPrintPlugin(),{
    name:'local-sketch-fonts',
    writeBundle(options) {
      cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts',resolve(options.dir!,'excalidraw/fonts'),{recursive:true})
    },
  }],
  base: './',
})
