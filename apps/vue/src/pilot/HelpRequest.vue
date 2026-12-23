<script setup lang="ts">
import {ref} from 'vue'
const email=ref(''),model=ref(''),message=ref(''),state=ref('idle')
async function submit(){
  if(state.value==='busy')return
  state.value='busy'
  try{
    const r=await fetch('/api/access/support',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email:email.value,model:model.value,message:message.value}),signal:AbortSignal.timeout(12000)})
    state.value=r.ok?'done':'error'
  }catch{state.value='error'}
}
</script>
<template>
  <details class="help-request">
    <summary>Написать в поддержку</summary>
    <p v-if="state==='done'" role="status">Обращение сохранено. Найти его можно в разделе «Поддержка» на тестовом стенде.</p>
    <form v-else @submit.prevent="submit">
      <label>Модель или ссылка на товар<input v-model.trim="model" required maxlength="120"></label>
      <label>Чем помочь?<textarea v-model.trim="message" required maxlength="600" rows="3" placeholder="Опишите результат пробы или предложите добавить модель"/></label>
      <label>Ваша почта<input v-model.trim="email" required maxlength="254" type="email" placeholder="reader@example.test"></label>
      <small>Тестовая форма. Используйте вымышленный адрес.</small>
      <button class="primary" :disabled="state==='busy'||!model||!message">Отправить обращение</button>
      <p v-if="state==='error'" role="alert">Проверьте поля и попробуйте ещё раз.</p>
    </form>
  </details>
</template>
<style scoped>
.help-request{margin-top:16px}
summary{color:var(--accent);font-weight:650;cursor:pointer}
form,label{display:grid;gap:8px;min-width:0}
form,p{margin-top:16px;font-size:.93rem}
form{gap:14px}
input,textarea{width:100%;min-width:0;color:var(--text);padding:10px;background:var(--board);border:1px solid var(--line);border-radius:9px;resize:vertical}
small{color:var(--muted)}
</style>
