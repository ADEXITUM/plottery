import type {RenderHand} from '../handwriting/engine'
import type {TableBlock} from '../data/model'
import {element,word,path,label,invalid,type BlockDrawing} from './block-drawing'

export function tableDrawing(table:TableBlock,hand:RenderHand,available:number):BlockDrawing{
  const cells=table.cells,cols=cells[0]?.length
  if(!cols||cols>6||cells.length>14||cells.some(r=>r.length!==cols||r.some(v=>v.length>120)))
    return invalid('Таблица','Разделите таблицу на части до 14 строк и 6 столбцов. В ячейке помещается до 120 символов.')
  const width=Math.min(available,170),col=(width-2)/cols
  const missing=new Set<string>()
  const rows=cells.map(row=>row.map(text=>{
    const parts:string[]=[]
    for(const token of text.trim().split(/\s+/)){
      const last=parts.at(-1)
      if(last&&(last.length+1+token.length)*2.3<=col-4)parts[parts.length-1]+=' '+token
      else if(token)parts.push(token)
    }
    return parts.map(part=>{
      const run=word(part,hand)
      for(const c of run.absent)missing.add(c)
      return run
    })
  }))
  const heights=rows.map(row=>4+6*Math.max(1,...row.map(cell=>cell.length)))
  const height=2+heights.reduce((a,b)=>a+b,0)
  return {width,height,description:cells.map(r=>r.join(' | ')).join('\n'),
    error:missing.size?'В таблице нет начертания для '+[...missing].join(' '):undefined,
    draw(){
      const g=element('g',{'data-table':''})
      for(let i=0;i<=cols;i++)g.append(path('M'+(1+i*col)+' 1V'+(height-1),.24))
      let y=1
      rows.forEach((row,i)=>{
        g.append(path('M1 '+y+'H'+(width-1),i===1?.42:.24))
        row.forEach((cell,j)=>cell.forEach((run,k)=>{
          const scale=Math.min(.114,(col-4)/run.width)
          label(g,run,1+(j+.5)*col,y+heights[i]/2+(k-(cell.length-1)/2)*6+scale*10,scale,.5)
        }))
        y+=heights[i]
      })
      g.append(path('M1 '+y+'H'+(width-1),.24))
      return g
    }}
}
