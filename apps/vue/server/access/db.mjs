import {AsyncLocalStorage} from 'node:async_hooks'
import {DatabaseSync} from 'node:sqlite'
import {createHash,randomUUID} from 'node:crypto'

export const day=86400000
export const hash=text=>createHash('sha256').update(text).digest('hex')

export class Fault extends Error {
  constructor(status,reason,message){
    super(message)
    this.status=status
    this.reason=reason
  }
}
export function valid(condition,message='Проверьте поля запроса.'){
  if(!condition)throw new Fault(400,'invalid',message)
}
export function fields(body,...names){
  valid(body && typeof body==='object' && !Array.isArray(body) &&
    Object.keys(body).length===names.length && names.every(name=>Object.hasOwn(body,name)))
}
export function uuid(value){
  valid(typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value))
  return value.toLowerCase()
}

// No awaits allowed between BEGIN and COMMIT, including mail delivery.
export function transaction(db,write){
  db.exec('BEGIN IMMEDIATE')
  try{
    const result=write()
    db.exec('COMMIT')
    return result
  }catch(error){
    db.exec('ROLLBACK')
    throw error
  }
}

export const requestId=new AsyncLocalStorage()
export function audit(db,at,action,actorId=null,targetId=null,reason=null){
  db.prepare('INSERT INTO events VALUES (?,?,?,?,?,?)')
    .run(requestId.getStore()??randomUUID(),at,action,actorId,targetId,reason)
}

export function checkSchema(db){
  if(db.prepare('PRAGMA application_id').get().application_id!==0x504c5459 ||
    db.prepare('PRAGMA user_version').get().user_version!==1)
    throw Error('Неизвестная версия базы учёта Plottery.')
}

export function openDatabase(filename){
  const db=new DatabaseSync(filename,{enableForeignKeyConstraints:true})
  try{
    db.exec('PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF')
    transaction(db,()=>{
      if(db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get())return checkSchema(db)
      db.exec(`
        PRAGMA application_id=0x504c5459;
        PRAGMA user_version=1;
        CREATE TABLE accounts (
          id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, createdAt INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE challenges (
          email TEXT PRIMARY KEY, digest TEXT NOT NULL, expiresAt INTEGER NOT NULL, attempts INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE rates (
          key TEXT PRIMARY KEY, expiresAt INTEGER NOT NULL, hits INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE sessions (
          digest TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES accounts,
          expiresAt INTEGER NOT NULL, admin INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE orders (
          id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES accounts, days INTEGER NOT NULL,
          amount INTEGER NOT NULL, currency TEXT NOT NULL, status TEXT NOT NULL
            CHECK(status IN ('pending','paid','refunded','cancelled')),
          createdAt INTEGER NOT NULL, paidAt INTEGER, refundedAt INTEGER, reference TEXT UNIQUE
        ) STRICT;
        CREATE UNIQUE INDEX pending ON orders(userId,days) WHERE status='pending';
        CREATE INDEX userOrders ON orders(userId,createdAt);
        CREATE TABLE batches (
          id TEXT PRIMARY KEY, label TEXT NOT NULL, days INTEGER NOT NULL,
          createdAt INTEGER NOT NULL, count INTEGER NOT NULL
        ) STRICT;
        CREATE TABLE codes (
          id TEXT PRIMARY KEY, batchId TEXT NOT NULL REFERENCES batches,
          digest TEXT NOT NULL UNIQUE, hint TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('available','redeemed','revoked')),
          userId TEXT REFERENCES accounts, redeemedAt INTEGER
        ) STRICT;
        CREATE INDEX batchCodes ON codes(batchId);
        CREATE TABLE grants (
          id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES accounts,
          source TEXT NOT NULL CHECK(source IN ('payment','activation','manual')),
          days INTEGER NOT NULL, startsAt INTEGER NOT NULL, endsAt INTEGER NOT NULL, revokedAt INTEGER
        ) STRICT;
        CREATE INDEX userGrants ON grants(userId,endsAt);
        CREATE TABLE events (
          id TEXT PRIMARY KEY, at INTEGER NOT NULL, action TEXT NOT NULL,
          actorId TEXT, targetId TEXT, reason TEXT
        ) STRICT;
        CREATE INDEX recentEvents ON events(at);
      `)
    })
    return db
  }catch(error){db.close();throw error}
}
