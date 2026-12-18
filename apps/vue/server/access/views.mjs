import {day} from './db.mjs'
import {expiration,plans} from './ledger.mjs'

export function session(db,at,account){
  if(!account)return {user:null,plans,orders:[]}
  const expiresAt=expiration(db,account.id)
  const user={...account,expiresAt,pro:expiresAt!==null && expiresAt>at}
  const orders=db.prepare(`
    SELECT id,days,amount,currency,status,createdAt,paidAt,refundedAt
    FROM orders WHERE userId=? ORDER BY rowid DESC
  `).all(account.id)
  return {user,plans,orders}
}

export function dashboard(db,at,adminEmail){
  const accounts=db.prepare(`
    SELECT a.id,a.email,a.createdAt,MAX(g.endsAt) AS expiresAt FROM accounts a
    LEFT JOIN grants g ON g.userId=a.id AND g.revokedAt IS NULL GROUP BY a.id ORDER BY a.rowid DESC
  `).all().map(a=>({...a,admin:a.email===adminEmail,pro:a.expiresAt!==null && a.expiresAt>at}))
  const orders=db.prepare(`
    SELECT o.*,a.email FROM orders o JOIN accounts a ON a.id=o.userId ORDER BY o.rowid DESC
  `).all()
  const batches=db.prepare(`
    SELECT b.*,SUM(c.status='redeemed') AS redeemed,SUM(c.status='available') AS available,
      SUM(c.status='revoked') AS revoked
    FROM batches b JOIN codes c ON b.id=c.batchId GROUP BY b.id ORDER BY b.rowid DESC
  `).all()
  const codes=db.prepare('SELECT id,batchId,hint,status,userId,redeemedAt FROM codes ORDER BY rowid DESC').all()
  const events=db.prepare('SELECT * FROM events ORDER BY rowid DESC LIMIT 200').all()
    .map(e=>({...e,ok:e.reason===null}))
  const {errors}=db.prepare('SELECT COUNT(*) AS errors FROM events WHERE at>? AND reason IS NOT NULL').get(at-day)
  const sum=(rows,key)=>rows.reduce((value,row)=>value+row[key],0)
  const paid=orders.filter(o=>o.status==='paid')
  const summary={
    accounts:accounts.length,active:accounts.filter(a=>a.pro).length,
    pending:orders.filter(o=>o.status==='pending').length,paid:paid.length,
    refunded:sum(orders.filter(o=>o.status==='refunded'),'amount'),net:sum(paid,'amount'),
    redeemed:sum(batches,'redeemed'),available:sum(batches,'available'),errors
  }
  return {summary,accounts,orders,batches,codes,events}
}
