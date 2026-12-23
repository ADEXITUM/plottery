import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import {cpSync,createReadStream} from 'node:fs'
import {resolve} from 'node:path'
import {lectureAPI} from './scripts/lecture.mjs'
import {lecturePrompt} from './src/editor/lecture-format'

const edition=process.env.PLOTTERY_EDITION
const studio=!edition||edition==='pro'
const dictionaries=['rus','eng']
const dictionary=(lang:string)=>resolve('node_modules/@tesseract.js-data',lang,'4.0.0_best_int',lang+'.traineddata.gz')
const headers={'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'}

const handwriting = resolve('../../research/handwriting')
const scenarios = resolve('../../tests/plotter/scenarios.js')

export default defineConfig({
  publicDir:studio?'public':false,
  define:{'import.meta.env.VITE_EDITION':JSON.stringify(edition||'local')},
  // Keep the browser experiments available without serving the entire repository.
  resolve: {alias: {'/research/handwriting': handwriting, '/tests/plotter/scenarios.js': scenarios}},
  server: {headers,fs: {allow: ['.', '../go/internal/sheet/bed-model.json', handwriting, scenarios]}},
  preview:{headers},
  plugins: [vue(),{
    name:'local-lecture-api',
    configureServer(server){server.middlewares.use(lectureAPI(lecturePrompt()))},
    configurePreviewServer(server){server.middlewares.use(lectureAPI(lecturePrompt()))},
  },{
    // Keep compressed language data opaque. A .gz suffix can make the
    // server decompress it before the offline manifest check.
    name:'local-print-ocr',
    configureServer(server){
      for(const lang of dictionaries)server.middlewares.use('/assets/ocr/'+lang+'.traineddata',(_,res)=>{
        res.setHeader('Content-Type','application/octet-stream')
        createReadStream(dictionary(lang)).pipe(res)
      })
    },
    writeBundle(options){
      if(studio)for(const lang of dictionaries)cpSync(dictionary(lang),resolve(options.dir!,'assets/ocr',lang+'.traineddata'))
    },
  },{
    name:'local-sketch-fonts',
    writeBundle(options) {
      if(studio)cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts',resolve(options.dir!,'excalidraw/fonts'),{recursive:true})
    },
  }],
  base: edition==='demo'?'/':'./',
})
