export function canPrintSpread(face:string|undefined,page:number,pages:number,single=false){
  return !single&&face==='lower'&&page>0&&page<pages
}
