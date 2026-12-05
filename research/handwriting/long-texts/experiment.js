import medical from './medical-lecture.txt?raw'
import survey from './survey-notes.txt?raw'
import workshop from './workshop-report.txt?raw'
import { compareMarkOrder } from '../mark-order.js'
import { notebook, runCase } from '../measure.js'

const samples = { medical, survey, workshop }

export function measureLongText(sample, seed = 17) {
  if (!Object.hasOwn(samples, sample)) throw new Error('Unknown text: ' + sample)
  const text = samples[sample].trim().replace(/\r\n?/g, '\n')
  const doc = {
    ...notebook,
    text,
    spread: {
      side: 'lower', alignToBody: true, firstRuleX: 11, foldY: 147.5,
      outerMargin: 20, outerMargins: { lower: 20, upper: 18 }, widths: { lower: 163, upper: 163 }
    },
    printOffsets: { left: { x: 3.5, y: -2.5 }, right: { x: 5, y: 0 } }
  }
  const hand = { ...window.PocherkPen.families.round, family: 'round', seed, forms: {} }
  const result = compareMarkOrder(doc, hand)
  const joined = runCase(doc, { ...hand, joins: 100 })
  const adaptive = result.rows.find(row => row.scope === 'select-per-word')
  if (adaptive.savedSeconds < 0) throw new Error('Adaptive order slowed down ' + sample)
  return {
    sample, seed,
    chars: [...text].length,
    words: [...text.matchAll(/\p{L}+/gu)].length,
    yo: [...text.matchAll(/ё/giu)].length,
    shortI: [...text.matchAll(/й/giu)].length,
    ...result,
    joins100: { pages: joined.pages, touches: joined.touches, seconds: joined.seconds }
  }
}
