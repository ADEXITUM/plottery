// Only the authenticated pilot entry points set this namespace, before opening any store.
let owner=''
export function selectOwner(id:string){
  if(!id||owner&&owner!==id)throw Error('Для смены пользователя откройте студию заново.')
  owner=id
}
export function databaseName(base:string){return owner?base+'.'+owner:base}
export function hasOwner(){return !!owner}
