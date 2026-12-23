<script setup lang="ts">
import {ref,computed} from 'vue'
const locales={
  ru:['Продавцам плоттеров','Добавьте Plottery в комплект','Проверим вашу модель','Сверим команды контроллера и рабочую область. Подготовим пробный лист для проверки механики.','Подготовим коды Pro','Согласуем срок и размер партии. Вложите код и ссылку на пробу в каждую коробку.','Заявка на сотрудничество','Модель или артикул','Количество','Рабочая почта','Отправить заявку','Спасибо! Заявка принята.','Не удалось отправить. Проверьте поля и повторите позже.','Тестовая заявка. Укажите вымышленный адрес.'],
  en:['For plotter sellers','Bundle Plottery with your plotter','Check your model','We review the controller commands and work area, then prepare a test page for your hardware.','Include Pro codes','Agree on a term and batch size. Add an activation code and a link to the trial in every box.','Partner enquiry','Model or SKU','Units','Business email','Submit enquiry','Thank you! Your enquiry was received.','Check the fields and try again later.','Test form. Use a fictitious email.'],
  zh:['绘图仪经销商','让您的写字机搭配 Plottery 出售','确认机型','核对控制器指令和工作范围，准备测试页并在真机上验证。','提供 Pro 激活码','商定有效期和数量。将激活码和试用链接放入每个包装盒。','合作申请','型号或商品编号','数量','联系邮箱','提交申请','感谢您提交申请！','请检查输入内容，稍后重试。','测试表单，请填写虚拟邮箱。']
}
const language=ref<keyof typeof locales>('ru'),t=computed(()=>locales[language.value])
const email=ref(''),model=ref(''),quantity=ref(10),state=ref('')
async function submit(){
  if(state.value==='busy')return
  state.value='busy'
  try{
    const r=await fetch('/api/access/partner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:email.value,model:model.value,quantity:quantity.value,language:language.value}),signal:AbortSignal.timeout(12000)})
    state.value=r.ok?'done':'error'
  }catch{state.value='error'}
}
</script>
<template>
  <section id="partners" class="wrap partners" :lang="language">
    <div class="intro">
      <div class="eyebrow">{{t[0]}}</div>
      <div class="languages" role="group" aria-label="Язык раздела продавцов">
        <button v-for="(title,key) in {ru:'Русский',en:'English',zh:'中文'}" :key="key" :aria-pressed="language===key" @click="language=key">{{title}}</button>
      </div>
      <h1 :key="language">{{t[1]}}</h1>
      <h3>{{t[2]}}</h3><p>{{t[3]}}</p>
      <h3>{{t[4]}}</h3><p>{{t[5]}}</p>
    </div>
    <div class="offer">
    <div class="pass" aria-hidden="true"><strong>Plottery <b>Pro</b></strong><span>••••　••••　••••</span></div>
    <form @submit.prevent="submit">
      <h3>{{t[6]}}</h3>
      <p v-if="state==='done'" role="status">✓ {{t[11]}}</p>
      <template v-else>
        <label>{{t[7]}}<input required maxlength="120" v-model.trim="model"></label>
        <label>{{t[8]}}<input type="number" required min="1" max="100000" v-model.number="quantity"></label>
        <label>{{t[9]}}<input type="email" required maxlength="254" placeholder="seller@example.test" v-model.trim="email"></label>
        <small>{{t[13]}}</small>
        <button class="primary" :disabled="state==='busy'||!model">{{state==='busy'?'…':t[10]}}</button>
        <p v-if="state==='error'" role="alert">{{t[12]}}</p>
      </template>
    </form></div>
  </section>
</template>
<style scoped>
.languages{display:flex;gap:5px;margin:20px 0;flex-wrap:wrap}
.languages button{padding:9px 13px;border:1px solid var(--edge);border-radius:10px;color:#bacee8}
.languages [aria-pressed=true]{background:#174047;color:var(--accent);border-color:var(--accent)}
.intro h3{margin:22px 0 6px;font-size:1.09rem}
.intro p,small{color:var(--muted);line-height:1.55}
.partners{min-height:calc(100svh - 184px);border:0}
.eyebrow{color:var(--accent);font-size:.83rem;font-weight:750;letter-spacing:.075em;text-transform:uppercase}
.offer{position:relative;padding-top:85px;isolation:isolate}
.pass{position:absolute;width:72%;left:16%;top:0;height:175px;border-radius:20px;background:radial-gradient(ellipse at 0 0,#aaffdc,transparent 70%),linear-gradient(128deg,#5ce6d8,#6b9def);box-shadow:inset 0 1px 2px white,0 0 100px #4adfcb45;z-index:-1;transform:rotate(6deg);display:flex;justify-content:space-between;align-items:baseline;padding:6%;animation:enter .8s ease-out}
.pass strong{color:#0c1b34;font-size:clamp(1rem,1.5vw,1.5rem);letter-spacing:-.06em}
.pass b{font-size:.8em;padding:2px 6px;border-radius:7px;background:#172b49;color:white}
.pass span{color:#12315b;font-size:clamp(.6rem,1.1vw,1rem)}
.intro h3:before{display:inline-grid;place-items:center;content:'1';width:30px;height:30px;margin-right:12px;border-radius:50%;background:#173843;color:var(--accent)}
.intro h3+h3:before,.intro p+h3:before{content:'2'}
form{overflow-wrap:anywhere;box-shadow:0 40px 72px #03061263,inset 0 1px 1px #c0efff36}
form h3{font-size:1.45rem}
.intro h1{margin:26px 0 36px;font-size:clamp(2.2rem,4.35vw,4.6rem);animation:enter .5s both;line-height:1.1;letter-spacing:-.04em}
form{padding:clamp(18px,3vw,38px);display:grid;gap:16px;border-radius:20px;border:1px solid var(--edge);background:linear-gradient(130deg,#172a40,#101c30);min-width:0}
label{display:grid;gap:7px;font-weight:600;font-size:.9rem;min-width:0}
input{border:1px solid #384d69;background:#0b1426;border-radius:9px;color:white;padding:12px;min-width:0;width:100%}
form p{color:var(--accent)}
@keyframes enter{from{opacity:0;translate:0 18px}}
@media(prefers-reduced-motion:reduce){*{animation:none!important}}
@media(max-width:760px){.offer{padding-top:60px}.pass{width:86%;left:7%}.intro h1{font-size:2.2rem}}
</style>
