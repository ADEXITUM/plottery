import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import {cpSync} from 'node:fs'
import {resolve} from 'node:path'
import {carriagePlugin} from './dev/carriage.mjs'
import {desktopPrintPlugin} from './dev/desktop-print.mjs'

export default defineConfig({
  plugins: [vue(),carriagePlugin(),desktopPrintPlugin(),{
    name:'local-sketch-fonts',
    writeBundle(options) {
      cpSync('node_modules/@excalidraw/excalidraw/dist/prod/fonts',resolve(options.dir!,'excalidraw/fonts'),{recursive:true})
    },
  }],
  base: './',
})
