import './runtime/priority.js'
import './runtime/other.js'
import './runtime/latin.js'
import './runtime/symbols.js'
import './runtime/ru-forms.js'
import './runtime/latin-digit-forms.js'
import './runtime/accents.js'
import './runtime/variation.js'
import './runtime/pen.js'
import './runtime/profile.js'
import './runtime/strokes.js'
import type {Hand,Glyph,Notebook} from '../data/model'
export type RenderHand=Hand & {personalForms?:Record<string,Glyph>}

export interface Pages { count:number; absent:string[]; text(index:number):string; flow(index:number,interactive?:boolean):SVGGElement }
export interface PenLine {first:number;end:number;next:number;stops:number[];hyphen?:number}
interface Engine {
  writer(text:string,hand:RenderHand):{chars:string[];absent:string[];take(first:number,width:number):PenLine;paint(line:PenLine,interactive:boolean):SVGGElement}
  lines(text:string,hand:RenderHand,options:{width:number; lineHeight:number; wrap:boolean}):{starts:number[];absent:string[];flow(first:number,count:number,offset:number,interactive:boolean):SVGGElement;text(first:number,count:number):string}
  paginate(text:string,hand:Hand,options:{width:number; lineHeight:number; wrap:boolean},rows:number):Pages
  render(text:string,hand:RenderHand,options?:{force?:Record<string,number>}):{page:SVGSVGElement;absent:Set<string>}
  library:Record<string,unknown[]>
  families:Record<string,{name:string}>
  withFamily(profile:RenderHand,family:string):RenderHand
  baseForm(family:string|undefined,char:string):number
}
declare global {
  interface Window {
    PocherkPen:Engine
    PocherkProfile:{read(defaults?:Partial<Hand>):Hand}
    PocherkVariation:{random(seed:number,index:number,channel:number):number}
    PocherkStrokes:{compile(letters:Notebook['letters']):Record<string,Glyph>}
  }
}
export const engine = window.PocherkPen
