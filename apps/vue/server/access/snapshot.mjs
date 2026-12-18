import {backup,DatabaseSync} from 'node:sqlite'
import {closeSync,openSync,unlinkSync} from 'node:fs'
import {checkSchema} from './db.mjs'

function verify(db){
  db.exec('PRAGMA trusted_schema=OFF')
  checkSchema(db)
  if(db.prepare('PRAGMA integrity_check').get().integrity_check!=='ok' ||
    db.prepare('PRAGMA foreign_key_check').get())
    throw Error('Ошибка проверки базы учёта.')
}

// Both snapshot and restore create a new file. Do not roll back a running
// service, keep a logged-in session, or allow replacing an unrelated file.
export async function copyLedger(source,destination){
  const db=new DatabaseSync(source,{readOnly:true})
  try{
    verify(db)
    closeSync(openSync(destination,'wx',0o600))
    try{
      await backup(db,destination)
      const copy=new DatabaseSync(destination)
      try{
        copy.exec(`
          PRAGMA trusted_schema=OFF;
          PRAGMA secure_delete=ON;
          DELETE FROM challenges;
          DELETE FROM sessions;
          DELETE FROM rates;
          VACUUM;
        `)
        verify(copy)
      }finally{copy.close()}
    }catch(error){
      unlinkSync(destination)
      throw error
    }
  }finally{db.close()}
}

if(import.meta.main){
  const [command,source,destination]=process.argv.slice(2)
  if(process.argv.length!==5 || !['backup','restore'].includes(command))
    throw Error('Укажите backup или restore, исходную базу и новый путь.')
  await copyLedger(source,destination)
  console.log('Копия проверена. Вход потребуется заново.')
}
