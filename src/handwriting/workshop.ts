import template from './template.html?raw'
import styles from './workshop.css?inline'

// Build the isolated handwriting editor from its template and local runtime.
const scripts=import.meta.glob<string>('./runtime/*.js',{eager:true,import:'default',query:'?raw'})
const ordered:string[]=[]
const markup=template.replace(/<script defer src="(runtime\/[^"]+)"><\/script>/g,(_,file)=>{
  const script=scripts['./'+file]
  if(!script) throw Error('Не найден модуль мастерской '+file)
  ordered.push('<script>'+script+'</script>')
  return ''
})
export default markup.replace('<link rel="stylesheet" href="workshop.css">',()=>'<style>'+styles+'</style>')
  .replace('</body>',()=>ordered.join('\n')+'</body>')
