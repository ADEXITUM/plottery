import {randomUUID} from 'node:crypto'
import {day,fields,hash,transaction,valid} from './db.mjs'

// One row per day, stage and subject. No URLs, document data or browser messages.
const stages=['visit','style','usb','start','printed','plans','usbError','appError','studioUsbError']
const bucket=at=>Math.floor(at/day)
export function initialize(db){
  db.exec(`CREATE TABLE IF NOT EXISTS observations (
    bucket INTEGER NOT NULL, subject TEXT NOT NULL, stage TEXT NOT NULL,
    firstAt INTEGER NOT NULL, lastAt INTEGER NOT NULL,
    PRIMARY KEY(bucket,subject,stage)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS bySubject ON observations(subject);`)
}
export function guest(req){
  const match=/(?:^|; *)plottery_visit=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.cookie||'')
  return match?'guest:'+hash(match[1]):null
}
export function visitCookie(req){
  return 'plottery_visit='+randomUUID()+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=2592000'+(req.socket.encrypted||req.securePilot?'; Secure':'')
}
const merge=` ON CONFLICT(bucket,subject,stage) DO UPDATE SET
  firstAt=min(firstAt,excluded.firstAt),lastAt=max(lastAt,excluded.lastAt)`
export function observe(db,at,subject,body){
  fields(body,'stage')
  valid(stages.includes(body.stage)&&!!subject)
  db.prepare('INSERT INTO observations VALUES(?,?,?,?,?)'+merge).run(bucket(at),subject,body.stage,at,at)
}
export function linkGuest(db,visitor,id){
  if(!visitor)return
  transaction(db,()=>{
    db.prepare('INSERT INTO observations SELECT bucket,?,stage,firstAt,lastAt FROM observations WHERE subject=?'+merge).run(id,visitor)
    db.prepare('DELETE FROM observations WHERE subject=?').run(visitor)
  })
}

export function report(db,from,end){
  const rows=db.prepare(`SELECT stage,COUNT(DISTINCT subject) n FROM observations
    WHERE bucket>=? AND bucket<? GROUP BY stage`).all(bucket(from),bucket(end))
  const counts=Object.fromEntries(stages.map(stage=>[stage,rows.find(r=>r.stage===stage)?.n??0]))
  const numbers=db.prepare(`SELECT
    COUNT(DISTINCT CASE WHEN createdAt>=? AND createdAt<? THEN userId END) ordered,
    COUNT(DISTINCT CASE WHEN paidAt>=? AND paidAt<? THEN userId END) paid,
    COUNT(DISTINCT CASE WHEN paidAt>=? AND paidAt<? AND EXISTS
      (SELECT 1 FROM orders prior WHERE prior.userId=o.userId AND prior.paidAt<o.paidAt AND prior.status='paid')
      THEN userId END) renewed,
    COALESCE(SUM(CASE WHEN paidAt>=? AND paidAt<? THEN amount ELSE 0 END),0) gross,
    COALESCE(SUM(CASE WHEN refundedAt>=? AND refundedAt<? THEN amount ELSE 0 END),0) refunded
    FROM orders o`).get(from,end,from,end,from,end,from,end,from,end)
  const {converted}=db.prepare(`SELECT COUNT(DISTINCT subject) converted FROM observations s
    JOIN orders o ON o.userId=s.subject AND o.paidAt>=s.firstAt AND o.paidAt<?
    WHERE stage='printed' AND bucket>=? AND bucket<?`).get(end,bucket(from),bucket(end))
  const {cancelled}=db.prepare(`SELECT COUNT(DISTINCT o.userId) cancelled FROM orders o
    JOIN events e ON e.targetId=o.id AND e.actorId=o.userId
    WHERE e.action='cancel' AND e.reason IS NULL AND e.at>=? AND e.at<?`).get(from,end)
  return {...counts,...numbers,converted,cancelled}
}

export function health(db,at){
  const {waiting}=db.prepare("SELECT COUNT(DISTINCT userId) waiting FROM orders WHERE status='pending' AND createdAt<=?").get(at-day)
  const {missing}=db.prepare(`SELECT COUNT(*) missing FROM orders o WHERE o.status='paid'
    AND NOT EXISTS (SELECT 1 FROM grants g WHERE g.id='payment:'||o.id AND g.userId=o.userId)`).get()
  const {delivery,internal,invalidCodes}=db.prepare(`SELECT
    COUNT(*) FILTER(WHERE reason='delivery') delivery,
    COUNT(*) FILTER(WHERE reason='internal') internal,
    COUNT(*) FILTER(WHERE action='redeem' AND reason IS NOT NULL) invalidCodes
    FROM events WHERE at>?`).get(at-900000)
  const {usbErrors}=db.prepare(`SELECT COUNT(DISTINCT subject) usbErrors FROM observations
    WHERE bucket>=? AND lastAt>? AND stage IN ('usbError','studioUsbError')`).get(bucket(at-900000),at-900000)
  return {waiting,missing,delivery,internal,invalidCodes,usbErrors}
}
export function insights(db,at){
  const today=bucket(at)*day
  return {month:report(db,today-29*day,today+day),today:report(db,today,today+day),health:health(db,at)}
}
