import {maxSide,type GrayImage} from './trace'

export async function readDrawing(file:File):Promise<{image:GrayImage;preview:string}> {
  if(file.size>12*1024*1024) throw Error('Выберите файл размером до 12 МБ.')
  const header=new Uint8Array(await file.slice(0,8).arrayBuffer())
  const png=[137,80,78,71,13,10,26,10].every((n,i)=>header[i]===n)
  const jpeg=header[0]===255 && header[1]===216 && header[2]===255
  if(!png&&!jpeg) throw Error('Выберите изображение PNG или JPEG.')
  const url=URL.createObjectURL(file)
  try {
    const img=new Image()
    await new Promise<void>((resolve,reject)=>{
      img.onload=()=>resolve();img.onerror=()=>reject(Error('Не удалось открыть изображение. Проверьте файл.'));img.src=url
    })
    if(img.naturalWidth*img.naturalHeight>40000000) throw Error('Изображение больше 40 Мп. Уменьшите его или обрежьте до рисунка.')
    const ratio=Math.min(1,maxSide/Math.max(img.naturalWidth,img.naturalHeight))
    const canvas=document.createElement('canvas')
    const width=canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio)),height=canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio))
    const ctx=canvas.getContext('2d',{willReadFrequently:true})!
    ctx.fillStyle='white';ctx.fillRect(0,0,width,height);ctx.imageSmoothingQuality='high'
    ctx.drawImage(img,0,0,width,height)
    const rgba=ctx.getImageData(0,0,width,height).data,gray=new Uint8Array(width*height)
    for(let i=0;i<gray.length;i++) gray[i]=Math.round(.2126*rgba[4*i]+.7152*rgba[4*i+1]+.0722*rgba[4*i+2])
    return {image:{width,height,gray},preview:canvas.toDataURL(png?'image/png':'image/jpeg',.88)}
  } finally {URL.revokeObjectURL(url)}
}
