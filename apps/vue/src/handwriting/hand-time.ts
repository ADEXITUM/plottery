import type {Hand,LetterDocument} from '../data/model'
import {typeset} from '../rendering/pages'
import {estimatePage} from '../plotter/page-time'
import type {PrintSpeed} from '../plotter/timing'
import {engine,type RenderHand} from './engine'

const paragraph:LetterDocument={
  title:'Проба',format:'a4',orientation:'portrait',ruling:'plain',handwritingPercent:75,
  ink:'blue',strength:52,blocks:[],scanSeed:0,
  text:'Первые лучи света прошли сквозь ветви. Птицы по очереди подхватили песню, и через минуту весь парк проснулся. На тропинке у пруда мальчик чертил прутиком круги.',
}
export const sampleText=paragraph.text

export function moreConnected(hand:RenderHand){
  const forms={...hand.forms}
  const changed:string[]=[]
  // Keep explicit choices and personal paths. More joins alone cannot
  // help block letters that have no anchors on either side.
  if(hand.family==='print'||hand.family==='mixed'){
    for(const [c,index] of Object.entries(engine.blockForms)){
      if(forms[c]?.length||hand.personalForms?.[c])continue
      const base=engine.library[c][engine.baseForm(hand.family,c)]
      if('entry' in base&&'exit' in base)continue
      forms[c]=[index]
      changed.push(c)
    }
  }
  const patch:Pick<Hand,'joins'|'forms'|'locked'>={joins:100,forms,locked:[...new Set([...hand.locked,'joins'])]}
  return {patch,changed}
}

export function measureHand(hand:RenderHand,speed:PrintSpeed){
  const pages=typeset(paragraph,hand)
  if(pages.count!==1)throw Error('Проба не поместилась на листе')
  return estimatePage(pages,0,speed)
}
