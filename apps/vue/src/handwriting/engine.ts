import './runtime/priority.js'
import './runtime/other.js'
import './runtime/latin.js'
import './runtime/symbols.js'
import './runtime/ru-forms.js'
import './runtime/latin-digit-forms.js'
import './runtime/styles.js'
import './runtime/accents.js'
import './runtime/variation.js'
import './runtime/pen.js'
import './runtime/profile.js'
import './runtime/strokes.js'
import type {Hand,Glyph,Notebook,Records} from '../data/model'
export type RenderHand=Hand & {personalForms?:Record<string,Glyph>}

export interface Pages { count:number; absent:string[]; text(index:number):string; flow(index:number,interactive?:boolean,styleLine?:(line:SVGGElement,first:number)=>void):SVGGElement }
export interface PenLine {first:number;end:number;next:number;stops:number[];hyphen?:number}
interface Engine {
  writer(text:string,hand:RenderHand):{chars:string[];absent:string[];take(first:number,width:number):PenLine;paint(line:PenLine,interactive:boolean,accent?:(i:number)=>boolean):SVGGElement}
  render(text:string,hand:RenderHand,options?:{force?:Record<string,number>;interactive?:boolean}):{page:SVGSVGElement;absent:Set<string>}
  download(text:string,hand:RenderHand):void
  library:Record<string,Glyph[]>
  blockForms:Record<string,number>
  families:Record<string,{name:string}>
  withFamily(profile:RenderHand,family:string):RenderHand
  baseForm(family:string|undefined,char:string):number
}
declare global {
  interface Window {
    PocherkPen:Engine
    PocherkSymbolExamples:Record<string,string>
    PocherkProfile:{read(defaults?:Partial<Hand>):Hand}
    PocherkVariation:{random(seed:number,index:number,channel:number):number;subpaths(path:string):string[]}
    PocherkStrokes:{
      valid(strokes:unknown):strokes is Notebook['letters'][string]
      compile(letters:Notebook['letters'],connected?:string[]):Record<string,Glyph>
      path(line:Notebook['letters'][string][number]):string
    }
  }
}
export const engine = window.PocherkPen

const descriptions:Record<string,string[]>={
  т:['С хвостиком','Печатная','Две дуги','С чертой','Угловатая'],
  п:['С выходом','Печатная','Дугой','Угловатая','С петлёй'],
  р:['С выходом','Печатная','С петлёй','На стойке','Открытая'],
  ч:['С выходом','Печатная','Чашей','Угловатая','С петлёй'],
}
export function formName(c:string,index:number){
  return descriptions[c]?.[index-engine.blockForms[c]]
}

// Rebuild a saved hand without borrowing strokes from the open document.
export function savedRenderHand({hand,notebook,libraryOnly}:Records['handwriting']):RenderHand {
  const personalForms=window.PocherkStrokes.compile(notebook.letters,notebook.connected)
  for(const char of libraryOnly??[])delete personalForms[char]
  return {...hand,personalForms}
}
