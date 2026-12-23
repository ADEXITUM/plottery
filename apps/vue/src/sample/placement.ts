import {onBed} from '../plotter/bed'
import {size} from '../rendering/pages'
import type {LetterDocument} from '../data/model'

export function samplePlacement(page:LetterDocument){
  const placement=page.bedPlacement
  if(!placement)return
  const sheet=size(page),rect=onBed({x:0,y:0,...sheet},sheet,placement)
  return {sample:true,page,placement,active:rect,heading:'Разместите лист на сетке',steps:[
    'Подойдёт любой лист, который полностью закрывает выделенную область '+rect.w+' × '+rect.h+' мм. Совместите левый край с сеткой.',
    'Начало области на '+rect.y+' мм ниже верхнего края сетки.',
    'Закрепите лист без зажима. Уберите руки и проверьте свободный ход каретки.',
  ]}
}
