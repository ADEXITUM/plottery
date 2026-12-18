import type {InjectionKey,ShallowRef} from 'vue'

export interface Series {id:string;page:number;count:number;seconds:number;run:number;simulated:boolean}
export const printSeries:InjectionKey<ShallowRef<Series|undefined>>=Symbol('printSeries')
