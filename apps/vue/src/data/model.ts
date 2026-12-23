import type {ExcalidrawElement} from '@excalidraw/excalidraw/element/types'
import type {ImageRecipe} from './image-recipe'

export type Theme = 'apricot' | 'tide'
export type Mode = 'write' | 'scan' | 'plot'
export type Ruling = 'ruled' | 'narrow' | 'grid' | 'dots' | 'plain'
export type Alignment='left'|'center'|'right'|'justify'
export type ObjectMode='flow'|'wrap'|'front'|'behind'
export type ClampEdge='top'|'bottom'|'left'|'right'|'none'
export type GridDirection='left'|'right'|'up'|'down'
export interface PointMm {x:number;y:number}
export interface BedProfile {edge:ClampEdge;depth:number;clampConfigured?:boolean;axes?:Partial<Record<'x'|'y',GridDirection>>;rulerOffset?:PointMm|null}

// Earlier studios saved the factory example (left, 23 mm) as the installed clamp.
export function migrateBed(bed?:BedProfile) {
  return bed?.edge==='left'&&bed.depth===23&&!bed.clampConfigured?{...bed,edge:'none' as const,depth:0}:bed
}
export interface PaperMargins {left:number;right:number;top:number;bottom:number}
export interface NotebookFrame {inner:number;outer:number;top:number;bottom:number}
export interface CellGrid {width:number;height:number;left:number;top:number;right?:number}
export interface BedPlacement extends PointMm {rotated:boolean;turn?:'left';anchor?:'firstLine'}
export interface ObjectBox {x:number;y:number;width:number;height:number;page:number}
export interface InkMark {start:number;end:number;kind:'underline'|'accent'}
export interface ParagraphStyle {pageBreakBefore?:boolean;heading?:boolean;underline?:boolean;accent?:boolean;indent?:number}
type Placement = {autoWrap?:boolean;id:string; after:number|null; mode?:ObjectMode; width?:number; height?:number; position?:{page:number;x:number;y:number}}
export type MathBlock = Placement & (
  {kind:'fraction'; numerator:string; denominator:string} |
  {kind:'graph'; points:string}
)
export interface DiagramNode {id:string; label:string; x:number; y:number}
export interface DiagramEdge {id:string; from:string; to:string; arrow:boolean}
export type DiagramBlock = Placement & {kind:'diagram'; nodes:DiagramNode[]; edges:DiagramEdge[]}
export type SketchMark = {transform:string} & (
  {kind:'stroke'; d:string} | {kind:'label'; text:string; x:number; y:number; size:number; width:number; align:number}
)
export type SketchContent = {elements:readonly ExcalidrawElement[]; width:number; height:number; marks:SketchMark[]}
export type PenPoint = [number,number]
export type TracedDrawing = {source:'image';originalId?:string;recipe?:ImageRecipe;width:number;height:number;strokes:PenPoint[][]}
export type Drawing = SketchContent | TracedDrawing
export type SketchBlock = Placement & {kind:'sketch'; drawing:Drawing}
export type TableBlock = Placement & {kind:'table';cells:string[][]}
export type DocumentBlock = TableBlock | MathBlock | DiagramBlock | SketchBlock
export interface Glyph {w:number;strokes:string[]}
export type SourceArea={kind:'block'|'frame'|'image';x:number;y:number;w:number;h:number}
export type SourceFragment={file:string;page:number;text?:string;image?:string;fileId?:string;area?:SourceArea}
export interface LetterDocument {
  sources?:SourceFragment[]
  id?:string
  handwritingPercent?:number
  firstPageSide?:'left'|'right'
  redMarginMm?:number
  printOffsets?:Partial<Record<'left'|'right',PointMm>>
  title: string; text: string; format: 'a4' | 'a5' | 'notebook'; orientation: 'portrait' | 'landscape'
  notebookSize?:{w:number;h:number}
  notebookLayout?:'upright'
  frame?:Partial<NotebookFrame>
  cellGrid?:CellGrid
  notebookProfileId?:string
  ruledStep?:number
  ruling: Ruling; ink: 'blue' | 'dark' | 'marker'; strength: number; scanSeed: number; scanInk?:boolean
  blocks: DocumentBlock[]
  alignments?:Alignment[]
  paragraphStyles?:ParagraphStyle[]
  snakeRows?:boolean
  marks?:InkMark[]
  margins?:PaperMargins
  bedPlacement?:BedPlacement
  spread?:{side:'upper'|'lower';alignToBody?:boolean;foldY:number;firstRuleX:number;outerMargin:number;widths?:Partial<Record<'upper'|'lower',number>>;outerMargins?:Partial<Record<'upper'|'lower',number>>;sideMargins?:Partial<Record<'upper'|'lower',Partial<PaperMargins>>>}
}
export type NotebookPaper=Pick<LetterDocument,'orientation'|'notebookSize'|'notebookLayout'|'frame'|'ruling'|'cellGrid'|'ruledStep'|'spread'|'margins'|'bedPlacement'|'redMarginMm'|'printOffsets'>
export interface NotebookProfile {id:string;name:string;paper:NotebookPaper}
export interface Hand {
  connection?:'balanced'|'flat'|'wave'|'arch'
  width?:number; rhythm?:number; flourish?:number
  slant: number; joins: number; roughness: number; spacing: number; size: number; seed: number
  forms: Record<string, number[] | null>; locked: string[]; family?: string
  review?: {status: string; preference?: string; refinements?: number}
}
export interface Notebook {connected?:string[];text: string; letters: Record<string, [number,number][][]>}
export interface Records {
  document: LetterDocument
  handwriting: {hand: Hand; notebook: Notebook; libraryOnly?:string[]; savedId?:string; passages: Record<'ru'|'en',number>}
  user: {name: string; theme: Theme; onboarded: boolean; bed?:BedProfile; notebooks?:NotebookProfile[]}
}
export interface SavedHand {
  id:string; name:string; author:string; updatedAt:string; handwriting:Records['handwriting']
}
export interface DocumentCopy {
  id:string; updatedAt:string; records:Records
}
export interface PrintCopy extends DocumentCopy {
  incomplete?:boolean; page:number; pages:number; elapsedSeconds?:number; simulated:boolean; digest:string; speed:'standard'|'fast'
}
export interface Library {
  hands:SavedHand
  documents:DocumentCopy
  prints:PrintCopy
}
// Only normalize detached, editable records. Keep print snapshots intact.
export function migrateHandwriting(value:Records['handwriting']){
  if(value?.hand)Reflect.deleteProperty(value.hand,'joinVersion')
}
export function migrateLibraryEntries(entries:readonly (SavedHand|DocumentCopy)[]){
  for(const entry of entries){
    if('handwriting' in entry)migrateHandwriting(entry.handwriting)
    else migrateHandwriting(entry.records.handwriting)
  }
}
export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
export const defaultText = 'Маша, привет!\n\nСегодня мы вышли к реке раньше обычного. На том берегу ещё лежал туман, а у моста уже было солнце.\n\nЯ взял с собой тетрадь в клетку. Вечером покажу тебе рисунок.\n\nДо встречи!\nМиша'
export function blankState(): Records {
  return {
    document:{handwritingPercent:75,title:'Письмо у реки',text:defaultText,format:'a4',orientation:'portrait',ruling:'plain',ink:'blue',strength:52,scanSeed:randomSeed(),blocks:[]},
    handwriting:{hand:{family:'round',slant:8,joins:95,roughness:18,spacing:15,size:100,seed:17,forms:{},locked:[]},notebook:{text:'Мама',letters:{}},passages:{ru:0,en:0}},
    user:{name:'',theme:matchMedia('(prefers-color-scheme: dark)').matches?'tide':'apricot',onboarded:false},
  }
}
