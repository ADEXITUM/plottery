import type {Hand} from '../data/model'

export const axes=[
  {key:'slant',name:'Наклон',min:-32,max:30,unit:'°',delta:10,prompt:'Какой наклон привычнее?',hint:'Сравните наклон длинных вертикальных штрихов.'},
  {key:'width',name:'Ширина букв',min:45,max:120,unit:'%',delta:16,prompt:'Какой ширины ваши буквы?',hint:'Сравните овалы и петли. В узком варианте буквы становятся вытянутыми при той же высоте строки.'},
  {key:'spacing',name:'Интервалы',min:0,max:80,unit:'',delta:24,prompt:'Как близко стоят буквы?',hint:'Обратите внимание на просветы внутри слова.'},
  {key:'joins',name:'Связность',min:0,max:100,unit:'%',delta:50,prompt:'Как часто вы отрываете ручку?',hint:'Сравните переходы от одной буквы к другой.'},
  {key:'roughness',name:'Неровность',min:0,max:100,unit:'%',delta:55,prompt:'Насколько ровно вы пишете?',hint:'Посмотрите, как меняются одинаковые буквы вдоль строки.'},
  {key:'rhythm',name:'Ритм строки',min:0,max:100,unit:'%',delta:55,prompt:'Как меняется ритм письма?',hint:'Смотрите, как меняются высота, наклон и расстояния в повторяющихся словах.'},
  {key:'flourish',name:'Размах соединений',min:0,max:100,unit:'%',delta:55,prompt:'Как вы ведёте линию между буквами?',hint:'Рассмотрите выделенный переход крупным планом.'},
  {key:'size',name:'Размер',min:80,max:120,unit:'%',delta:14,prompt:'Какой размер письма ближе?',hint:'Оба образца показаны в одном масштабе.'},
] as const
type Axis=typeof axes[number]
export type Question={kind:'family'}|{kind:'form';letter:string}|{kind:'axis';axis:Axis;fine?:boolean}

export function axisValue(hand:Hand,axis:Axis){
  return hand[axis.key]??(axis.key==='width'?100:55)
}

export function questions(text:string,hand:Hand,available:(letter:string)=>boolean):Question[]{
  const counts=new Map<string,number>()
  for(const letter of text.normalize('NFC')){
    if(available(letter)&&!hand.forms[letter]?.length)counts.set(letter,(counts.get(letter)??0)+1)
  }
  const letters=[...counts.keys()].sort((a,b)=>counts.get(b)!-counts.get(a)!)
  // Give a minority script a place even when one alphabet dominates the page.
  const first=[/[а-яё]/i,/[a-z]/i,/\d/].flatMap(re=>letters.filter(c=>re.test(c)).slice(0,1))
  const forms=[...new Set([...first,...letters])].slice(0,6)
  const plan:Question[]=[{kind:'family'}]
  for(const axis of axes){
    if(!hand.locked.includes(axis.key))plan.push({kind:'axis',axis})
    const letter=forms.shift()
    if(letter)plan.push({kind:'form',letter})
  }
  return plan
}

export function range(hand:Hand,axis:Axis,fine=false){
  const middle=axisValue(hand,axis)
  const delta=fine?Math.round(axis.delta/3):axis.delta
  return [Math.max(axis.min,middle-delta),Math.min(axis.max,middle+delta)]
}

export function inContext(text:string,letter:string){
  const script=/\p{Script=Cyrillic}/u.test(letter)?/\p{Script=Cyrillic}+/gu:
    /\p{Script=Latin}/u.test(letter)?/\p{Script=Latin}+/gu:null
  const words=text.normalize('NFC').match(script??/\S+/gu)??[]
  let line=''
  const candidates=[]
  for(const word of new Set(words)){
    if(!word.includes(letter)||word.length>19)continue
    // Preserve complete numbers, formulae and punctuation in their original order.
    if(!script){
      if(line.length+word.length<=22)line+=(line?' ':'')+word
      continue
    }
    const chars=Array.from(word),positions=new Set<string>(),neighbors=new Set<string>()
    chars.forEach((c,i)=>{
      if(c!==letter)return
      positions.add(chars.length===1?'alone':i===0?'first':i===chars.length-1?'last':'inside')
      if(i)neighbors.add('left'+chars[i-1])
      if(i+1<chars.length)neighbors.add('right'+chars[i+1])
    })
    candidates.push({word,positions,neighbors})
  }
  // Cover word positions first, then use the remaining space for different joins.
  const shown=new Set<string>()
  for(const key of ['positions','neighbors'] as const){
    while(line.length<23){
      let best:typeof candidates[number]|undefined,gain=0
      for(const candidate of candidates){
        if(line.length+candidate.word.length>22)continue
        let score=0
        for(const feature of candidate[key])if(!shown.has(feature))score++
        if(score>gain||(score===gain&&best&&candidate.word.length<best.word.length)){
          gain=score
          best=candidate
        }
      }
      if(!best)break
      line+=(line?' ':'')+best.word
      for(const value of best.positions)shown.add(value)
      for(const value of best.neighbors)shown.add(value)
    }
  }
  return line||letter
}

export const alphabets=[
  {name:'Русский',letters:'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'},
  {name:'English',letters:'ABCDEFGHIJKLMNOPQRSTUVWXYZ'},
  {name:'Цифры',letters:'0123456789'},
]

// Use a real word when the current document has no example of the chosen letter.
const examples=[
  'Апрель Берег Ветер Город Дорога Ель Ёжик Жизнь Звезда Ирис Йога Книга Лето Море Небо Окно Письмо Река Солнце Трава Утро Форма Хлеб Цвет Часы Школа Щука Объём Сыр День Эхо Юг Яблоко',
  'April Blue Cloud Dawn Earth Field Garden House Island June Kite Light Music North Ocean Paper Quiet River Summer Time Under Voice Water Xmas Yellow Zebra',
].map(row=>row.split(' '))
export function exampleWord(c:string){
  const i=alphabets.slice(0,2).findIndex(group=>group.letters.includes(c.toUpperCase()))
  if(i<0)return c
  const word=examples[i][alphabets[i].letters.indexOf(c.toUpperCase())]
  if(c===c.toLowerCase())return word.toLowerCase()
  return word.includes(c)?word:word.toUpperCase()
}

export function wrapSample(text:string,width=26){
  const lines:string[]=[]
  for(const paragraph of text.split(/\r?\n/)){
    let line=''
    for(const word of paragraph.split(/\s+/)){
      if(line&&line.length+word.length>=width){lines.push(line);line=''}
      const chars=Array.from(word)
      while(chars.length>width)lines.push(chars.splice(0,width).join(''))
      line+=(line?' ':'')+chars.join('')
    }
    lines.push(line)
  }
  return lines.join('\n')
}
