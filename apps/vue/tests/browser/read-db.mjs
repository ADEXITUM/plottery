// A read transaction waits for pending writes to the same store before reload.
export async function readDB(page,kind,name='plottery-library'){
  return page.evaluate(([kind,name])=>new Promise((resolve,reject)=>{
    const db=indexedDB.open(name)
    db.onsuccess=()=>{
      const read=db.result.transaction(kind).objectStore(kind).getAll()
      read.onerror=()=>{reject(read.error);db.result.close()}
      read.onsuccess=()=>{resolve(read.result);db.result.close()}
    }
    db.onerror=()=>reject(db.error)
  }),[kind,name])
}
