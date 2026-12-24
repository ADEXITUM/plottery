import type {Ruling} from '../data/model'

export const rulingNames={
  plain:'Без разлиновки',grid:'В клетку',ruled:'В линейку',narrow:'В узкую линейку',dots:'В точку',
} satisfies Record<Ruling,string>

export const mm=(value:number)=>value.toLocaleString('ru-RU',{maximumFractionDigits:2})
