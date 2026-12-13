import {createElement} from 'react'
import {createRoot} from 'react-dom/client'
import {Excalidraw,convertToExcalidrawElements} from '@excalidraw/excalidraw'
import type {ExcalidrawImperativeAPI} from '@excalidraw/excalidraw/types'
import type {ExcalidrawLinearElement} from '@excalidraw/excalidraw/element/types'
import type {Drawing} from '../../data/model'
import '@excalidraw/excalidraw/index.css'
export {convertSketch} from './convert'

function scene(drawing?:Drawing) {
  if(!drawing) return []
  if('elements' in drawing) return drawing.elements
  return convertToExcalidrawElements(drawing.strokes.map(stroke=>{
    const [x,y]=stroke[0]
    const points=stroke.map(p=>[p[0]-x,p[1]-y] as ExcalidrawLinearElement['points'][number])
    return {type:'line',x,y,points,roughness:0,roundness:null,strokeWidth:1,customData:{plotteryCenterline:true}}
  }))
}
export function mountSketch(host:HTMLElement,drawing:Drawing|undefined,dark:boolean,ready:(api:ExcalidrawImperativeAPI)=>void) {
  const root=createRoot(host)
  root.render(createElement(Excalidraw,{
    langCode:'ru-RU',theme:dark?'dark':'light',aiEnabled:false,handleKeyboardGlobally:false,
    initialData:{elements:scene(drawing),scrollToContent:true},excalidrawAPI:ready,
    UIOptions:{tools:{image:false},canvasActions:{loadScene:false,export:false,saveToActiveFile:false,saveAsImage:false,changeViewBackgroundColor:false}},
  }))
  return ()=>root.unmount()
}
