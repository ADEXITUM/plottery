<script setup lang="ts">
import {computed,defineAsyncComponent,onMounted,onUnmounted,ref} from 'vue'
import Brand from '../components/Brand.vue'
import Icon from '../components/Icon.vue'
import {blankState} from '../data/model'
import {engine} from '../handwriting/engine'
import {travel} from '../plotter/bed'
import {usbSupported} from '../plotter/usb-support'
import Account from './Account.vue'
import PlotterScene from './PlotterScene.vue'
import type {Plan} from './session'
import StudioShowcase from './StudioShowcase.vue'
import HelpRequest from './HelpRequest.vue'
import Partners from './Partners.vue'
import ClampScene from '../plotter/ClampScene.vue'
import {track} from './track'
const catalog=location.pathname==='/plotters/'
const partners=location.pathname==='/partners/'
const Trial=defineAsyncComponent(()=>import('../sample/Sample.vue'))
const checking=ref(false),entered=ref(false)
function verified(){
  if(entered.value)return
  entered.value=true
  history.replaceState(null,'','/studio/?sample')
  document.title='Студия · Пробная печать · Plottery'
  track('studio')
}
const active=ref(''),progress=ref(0)
function scroll(){
  const limit=document.documentElement.scrollHeight-innerHeight
  progress.value=limit>0?Math.max(0,Math.min(1,scrollY/limit)):0
  active.value=catalog?'plotters':partners?'partners':progress.value>=.995?'partners':links.filter(([id])=>(document.getElementById(id)?.getBoundingClientRect().top??Infinity)<=innerHeight*.37).at(-1)?.[0]??''
}
onUnmounted(()=>{window.removeEventListener('scroll',scroll);window.removeEventListener('resize',scroll)})

const menu=ref(false)
const plans=ref<Plan[]>([])
const account=ref<InstanceType<typeof Account>>()
const saving=computed(()=>{
  const [short,long]=[...plans.value].sort((a,b)=>a.days-b.days)
  if(!short||!long||long.days%short.days)return
  const difference=long.days/short.days*short.amount-long.amount
  if(difference>0)return 'На '+long.days+' дней вы экономите '+difference.toLocaleString('ru')+' ₽ по сравнению с продлением каждые '+short.days+' дней.'
})
const canPrint=usbSupported()
const link=location.origin+'/plotters/'
const copied=ref(false),manual=ref(false)
async function copy(){
  try{await navigator.clipboard.writeText(link);copied.value=true}
  catch{manual.value=true}
}
const original=blankState().handwriting.hand
const hand=ref('round')
const samples=['round','angular','print','swift']
const script=(text:string,id:string)=>engine.render(text,engine.withFamily(original,id)).page.outerHTML
const title=script('Ваш почерк.','round')
const roughness=ref(35)
const writing=computed(()=>{
  const pen={...engine.withFamily(original,hand.value),roughness:roughness.value}
  return ['Оставлю пару строк','на память об этом дне.'].map(line=>engine.render(line,pen).page.outerHTML)
})
const links=[['studio','Возможности'],['hand','Почерк'],['plotters','Плоттеры'],['pro','Pro'],['partners','Продавцам']]
const route=(id:string)=>'/#'+id
const devices=[{name:'Пишущая машина A4',sku:'5821149639',url:'https://www.ozon.ru/product/avtomaticheskaya-pishushchaya-mashina-dlya-tetradey-i-dokumentov-5821149639/',width:travel.width,height:travel.height}]
const features=[
  ['pages','Свои документы','Набирайте текст или переносите его из Word и PDF. Сохраняйте работы и возвращайтесь к ним в Студии.'],
  ['spark','Все инструменты Студии','Распознавание речи и текста, подготовка конспектов, настройка букв, схемы и контуры рисунков.'],
  ['image','На бумаге или в файле','Печать на плоттере, повтор готовых страниц и экспорт с эффектом скана в PNG или PDF.'],
] as const
onMounted(()=>{
  window.addEventListener('scroll',scroll,{passive:true})
  window.addEventListener('resize',scroll)
  scroll()
  if(location.hash)document.getElementById(location.hash.slice(1))?.scrollIntoView()
})
function viewPlans(days?:number){
  account.value?.open(days)
}
</script>

<template>
  <Trial v-if="checking" from-home :class="{waiting:!entered}" @verified="verified" @leave="!entered&&(checking=false)"/>
  <div v-if="!entered" id="home" class="landing" @keydown.esc="menu=false">
    <header class="masthead" :class="{scrolled:progress>0}">
      <div class="read-progress" :style="{transform:'scaleX('+progress+')'}"/>
      <div class="wrap">
        <a href="/" class="brand" aria-label="Plottery"><Brand/></a>
        <nav id="sections" :class="{expanded:menu}" aria-label="Навигация по сайту">
          <a v-for="[id,label] in links" :key="id" :href="route(id)" :aria-current="active===id?'location':undefined" @click="menu=false">{{label}}</a>
        </nav>
        <div class="sign">
          <a v-if="progress>.09" href="#home" class="mobile-up" aria-label="Наверх">↑</a>
          <Account ref="account" landing @plans="plans=$event"/>
          <a class="studio-link" href="/studio/">Студия <Icon name="diagonal"/></a>
          <button aria-label="Меню" class="toggle" aria-controls="sections" :aria-expanded="menu" @click="menu=!menu"><Icon :name="menu?'cross':'menu'"/></button>
        </div>
      </div>
    </header>

    <main @click="menu=false">
      <Partners v-if="partners"/>
      <template v-else-if="catalog">
        <section id="check" class="wrap compat">
          <div class="intro">
            <div class="eyebrow"><Icon name="usb"/>Совместимость</div>
            <h1>Поддерживаемые плоттеры</h1>
            <p>Подключите плоттер к компьютеру по USB и включите питание. Выберите его порт в Chrome или Edge. Проверка начнётся без движения ручки.</p>
            <button v-if="canPrint" class="cta" :disabled="checking" @click="checking=true"><Icon name="usb"/>Проверить мой плоттер</button>
            <template v-else>
              <p>Для USB откройте эту страницу в Chrome или Edge на компьютере.</p>
              <button class="txt" @click="copy"><Icon name="clipboard"/>{{copied?'Ссылка скопирована':'Скопировать ссылку на проверку'}}</button>
              <p v-if="manual">{{link}}</p>
            </template>
          </div>
          <ul class="model-list" aria-label="Поддерживаемые модели">
            <li v-for="device in devices" :key="device.sku">
              <div class="device"><ClampScene catalog/></div>
              <div class="model-info">
                <div class="eyebrow"><i/>Поддерживается</div>
                <h2>{{device.name}}</h2>
                <p>Чёрный стол с сеткой, продольная направляющая и прижим слева.</p>
                <dl><div><dt>Ход ручки</dt><dd>{{device.width}} × {{device.height}} мм</dd></div><div><dt>Артикул Ozon</dt><dd>{{device.sku}}</dd></div></dl>
                <a class="txt" :href="device.url" target="_blank" rel="noopener noreferrer">Сравнить с фото на Ozon <Icon name="diagonal"/></a>
              </div>
            </li>
          </ul>
        </section>
        <section class="wrap help">
          <div><h2>Остались вопросы?</h2><a class="txt" href="/studio/?sample">Открыть демо Студии <Icon name="arrow"/></a></div>
          <div>
            <details><summary>У меня другая модель или версия</summary>
              <p>У похожих машин могут различаться прошивки. Если команды и настройки осей подходят, предложим проверить подъём ручки и движение по кругу в воздухе. Каждая проба запускается отдельно.</p>
            </details>
            <details><summary>Компьютер не видит плоттер</summary>
              <p>Проверьте питание и кабель USB с передачей данных. Закройте другие программы и вкладки с плоттером. Если порт не появился, уточните у продавца, нужен ли драйвер.</p>
            </details>
            <details><summary>Как измерить ход каретки?</summary>
              <p>Сверьтесь с инструкцией к устройству. Нужен полный ход кончика ручки от верхнего правого упора влево и вниз. В Студии Pro перед выбором порта откройте «Настроить ход каретки» и введите оба расстояния в миллиметрах.</p>
            </details>
            <HelpRequest/>
          </div>
        </section>
      </template>
      <template v-else>
      <section class="hero wrap">
        <div class="pitch">
          <div class="eyebrow"><i></i>Для пишущих плоттеров</div>
          <h1 aria-label="Ваш плоттер. Ваш почерк.">Ваш плоттер.<span aria-hidden="true" v-html="title"/></h1>
          <p>Превратите текст, запись лекции или фото в рукописную страницу. Распечатайте её обычной ручкой на плоттере или сохраните как скан.</p>
          <div class="actions">
            <a class="cta" href="/studio/?sample"><Icon name="pen"/>Попробовать бесплатно</a>
            <a class="txt" href="/plotters/">Подойдёт ли мой плоттер?<Icon name="next"/></a>
          </div>
          <div class="note"><Icon name="check"/>Пробная печать без регистрации</div>
        </div>
        <PlotterScene/>
      </section>

      <StudioShowcase/>

      <section id="hand" class="wrap hands">
        <div class="notebook">
          <div class="paper-stack">
            <div class="page">
              <div :key="hand" class="ink"><div v-for="line in writing" :key="line" v-html="line"/></div>
            </div>
          </div>
          <div role="group" class="hand-selector" aria-label="Примеры почерка">
            <button v-for="id in samples" :key="id" :aria-pressed="hand===id" @click="hand=id">{{engine.families[id].name}}</button>
          </div>
          <label class="rough"><span>Аккуратно</span><input type="range" min="0" max="100" v-model.number="roughness" aria-label="Неровность почерка"/><span>Небрежно</span></label>
          <a class="txt" :href="'/studio/?sample&family='+hand+'&roughness='+roughness">Открыть этот почерк в Студии <Icon name="arrow"/></a>
        </div>
        <div class="intro">
          <div class="eyebrow"><Icon name="pen"/>Мастерская почерка</div>
          <h2>Узнаёте свой почерк?</h2>
          <p>Сфотографируйте несколько строк своего почерка. Студия подберёт три похожих варианта. Меняйте наклон, расстояния и даже форму отдельных букв.</p>
          <p class="subtle">Студия слегка меняет повторяющиеся буквы, как при письме от руки. Подвиньте ползунок и посмотрите, как меняется аккуратность штрихов и появляются мелкие помарки.</p>
          <a href="/studio/?sample=photo" class="cta"><Icon name="camera"/>Подобрать по фото</a>
        </div>
      </section>

      <section id="plotters" class="wrap twin">
        <a class="check-call" href="/plotters/">
          <Icon name="usb"/>
          <h3>Уже есть плоттер или выбираете новый?</h3>
          <p>Сравните модели по фото или проверьте свою через USB.</p>
          <span class="txt">Поддерживаемые плоттеры <Icon name="arrow"/></span>
        </a>
        <div class="demo-call">
          <Icon name="pen"/>
          <h3>Готовы к пробе?</h3>
          <p>Выберите почерк и напечатайте готовый образец на своём листе.</p>
          <a class="txt" href="/studio/?sample">Открыть демо <Icon name="arrow"/></a>
        </div>
      </section>

      <section id="pro" class="wrap upgrade">
        <div class="intro">
          <div class="eyebrow"><Icon name="spark"/>Plottery Pro</div>
          <h2>Тот же почерк. Теперь на вашем тексте.</h2>
          <p>Перенесите свой почерк из демо в Студию. Соберите конспект из записи лекции, добавьте рисунки и подготовьте к печати целую тетрадь.</p>
          <div class="benefits">
          <article v-for="[icon,heading,description] in features" :key="icon">
            <Icon :name="icon"/><div><h3>{{heading}}</h3><p>{{description}}</p></div>
          </article>
          </div>
        </div>
        <div class="pricing">
          <h3>Выберите срок Pro</h3>
          <p>Все инструменты доступны на любой срок.</p>
          <div class="prices">
          <button class="plan" v-for="(plan,i) in plans" :key="plan.days" @click="viewPlans(plan.days)">
            <span><b>{{plan.days}} дней</b><small>{{i===0?'Для одной задачи':'Для регулярной печати'}}</small></span>
            <span><strong>{{plan.amount.toLocaleString('ru')}} ₽</strong><small>{{(plan.amount*30/plan.days).toLocaleString('ru',{maximumFractionDigits:2})}} ₽ за 30 дней</small></span>
            <Icon name="arrow"/>
          </button>
          </div>
          <button v-if="!plans.length" class="cta" @click="viewPlans()">Посмотреть тарифы</button>
          <p v-if="saving" class="saving">{{saving}}</p>
          <p class="subtle">Разовый платёж, без автопродления. Для новых работ нужен интернет. В пилоте списаний нет.</p>
          <button class="txt" @click="account?.open(undefined,true,true)">У меня код из коробки <Icon name="next"/></button>
        </div>
      </section>

      <a id="partners" class="wrap seller-call" href="/partners/">
        <div class="pack" aria-hidden="true"><i>Plottery</i><b>Pro</b></div>
        <div><h3>Продаёте плоттеры?</h3><p>У нас есть предложение для вас. Добавьте Студию и код Pro в комплект с плоттером.</p></div>
        <span class="studio-link">Узнать условия <Icon name="arrow"/></span>
      </a>
      </template>
      <a class="back-top" v-if="progress>.09" href="#home" aria-label="Наверх">↑</a>
    </main>
    <footer class="wrap"><span>Plottery</span><a href="/studio/">Студия</a><a href="/plotters/">Помощь с USB</a><a href="/partners/">Продавцам</a></footer>
  </div>
</template>
<style scoped src="./landing.css"></style>
