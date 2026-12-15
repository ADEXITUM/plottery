<script setup lang="ts">
import {ref,onMounted,onBeforeUnmount} from 'vue'
import {megabytes,registry,type StorageRow,type Model} from './local-models'
const descriptions={
  small:['Whisper Small','Диктовка и аудиофайлы'],
  base:['Whisper Base','Речь на слабых устройствах'],
  qwen:['Qwen3 0.6B','Обработка текста · эксперимент']
}
const models=ref<StorageRow[]>([])
const active=ref<Model>(),status=ref('Проверяем хранилище…'),fraction=ref<number>()
let controller:AbortController|undefined
onBeforeUnmount(()=>controller?.abort())
async function refresh(){
  try{
    const rows=await (await registry()).inventory()
    models.value=rows.sort((a,b)=>Number(a.id==='qwen')-Number(b.id==='qwen'))
  }
  catch{status.value='Хранилище браузера недоступно.'}
}
onMounted(()=>{status.value='';void refresh()})
async function update(id:Model,remove=false){
  active.value=id
  const task=new AbortController()
  if(!remove)controller=task
  status.value=remove?'Удаляем модель…':'Подготовка загрузки…'
  try{
    const api=await registry()
    if(remove)await api.removeModels([id])
    else await api.install(id,task.signal,(n,total)=>{
      fraction.value=n/total
      status.value=n===total?'Проверяем файлы…':'Загрузка · '+megabytes(n)+' из '+megabytes(total)+' · '+Math.floor(n*100/total)+'%'
    })
    status.value=descriptions[id][0]+(remove?' удалена.':' готова к работе.')
  }catch(e){
    status.value=task.signal.aborted?'Загрузка остановлена. Проверенные файлы сохранены.':
      e instanceof DOMException&&e.name==='QuotaExceededError'?'Освободите место в браузере.':'Загрузка или запись не удалась. Проверьте соединение и свободное место.'
  }finally{
    await refresh()
    active.value=undefined;controller=undefined;fraction.value=undefined
  }
}
</script>
<template>
  <div class="models">
    <p>Файлы хранятся в этом браузере. Общие компоненты скачиваются один раз. Для загрузки оставьте окно открытым.</p>
    <section v-for="row in models" :key="row.id">
      <h3>{{descriptions[row.id][0]}} <small>{{megabytes(row.total)}}</small></h3>
      <p>{{descriptions[row.id][1]}}</p>
      <div class="inline">
        <template v-if="active===row.id">
          <progress v-if="fraction!=null" :value="fraction" aria-label="Загрузка модели"/>
          <button v-if="controller" class="quiet" @click="controller?.abort()">Остановить</button>
        </template>
        <template v-else>
          <button v-if="row.remaining" class="quiet" :disabled="!!active" @click="update(row.id)">{{row.installed?'Докачать':'Скачать'}} {{megabytes(row.remaining)}}</button>
          <b v-else>Готова</b>
          <button v-if="row.installed" class="link-btn" :disabled="!!active" @click="update(row.id,true)">Удалить</button>
        </template>
      </div>
    </section>
    <section><h3>Tesseract · RU / EN</h3><p>Текст со сканов · встроено в студию</p></section>
    <p v-if="status" role="status">{{status}}</p>
  </div>
</template>
<style scoped>
.models {display:grid;gap:16px;font-size:.88rem;color:var(--muted)}
section {border-top:1px solid var(--line);padding-top:12px}
h3 {display:flex;justify-content:space-between;align-items:center;font-size:1rem;color:var(--text)}
small {font-weight:400;color:var(--muted)}
.inline {margin-top:8px;justify-content:space-between}
b,[role=status] {color:var(--accent)}
progress {min-width:60px;flex:1;width:0;accent-color:var(--accent)}
</style>
