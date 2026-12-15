import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import {cpSync} from 'node:fs'
import {resolve} from 'node:path'
import {lectureAPI} from './server/lecture.mjs'
import {lecturePrompt} from './src/editor/lecture-format'

const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}

const handwriting = resolve('../../research/handwriting')
const scenarios = resolve('../../tests/plotter/scenarios.js')

export default defineConfig({
  // Keep the browser experiments available without serving the entire repository.
  resolve: {alias: {'/research/handwriting': handwriting, '/tests/plotter/scenarios.js': scenarios}},
  server: {headers,fs: {allow: ['.', '../go/internal/sheet/bed-model.json', handwriting, scenarios]}},
  preview:{headers},
  plugins: [vue(),{
    name:'local-lecture-api',
    configureServer(server){server.middlewares.use(lectureAPI(lecturePrompt()))},
    configurePreviewServer(server){server.middlewares.use(lectureAPI(lecturePrompt()))},
  },{
    name:'local-sketch-fonts',
    writeBundle(options) {
      cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts',resolve(options.dir!,'excalidraw/fonts'),{recursive:true})
    },
  }],
  base: './',
})
