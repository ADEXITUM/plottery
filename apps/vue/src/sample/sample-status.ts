import {upperRightPark} from '../plotter/bed'
import type {PlotterStatus} from '../plotter/protocol'

export type Snapshot={port:'Web Serial'|'SIM';raw:string;digest:string;count:number;first:[number,number]}

function matches(s:PlotterStatus,job:Snapshot){
  return !s.busy&&s.simulated===(job.port==='SIM')&&s.port===job.port&&s.bound&&s.liftReady&&!s.down&&s.jobDigest===job.digest&&
    s.singlePage&&s.page===1&&s.pages===1&&!s.turnPage&&s.strokes===job.count
}
export function checked(s:PlotterStatus,job:Snapshot){
  return s.phase==='preview'&&s.checked&&matches(s,job)&&s.x===job.first[0]&&s.y===job.first[1]
}
export function parked(s:PlotterStatus,job:Snapshot){
  return s.phase==='print'&&matches(s,job)&&s.sent===job.count&&!s.returning&&s.x===upperRightPark.x&&s.y===upperRightPark.y
}
