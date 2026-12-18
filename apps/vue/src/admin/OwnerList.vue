<script setup lang="ts" generic="T extends {id:string}">
import { computed, ref, watch } from 'vue'
import Icon from '../components/Icon.vue'

const props = defineProps<{
  title:string
  rows:T[]
  states:Record<string,string>
  placeholder:string
  state:(value:T)=>string
  search:(value:T)=>string
  email?:(value:T)=>string
  initial?:string
  initialSearch?:string
}>()

const selected = ref(props.initial || '')
const query = ref(props.initialSearch || '')
const requestedPage = ref(1)
const pageSize = 20
watch([selected,query],() => { requestedPage.value = 1 })
const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  // Direct links from a profile or an order must match the whole address.
  const exact = !!q && q===props.initialSearch && props.email
  return props.rows.filter(row => (!selected.value || props.state(row) === selected.value)
    && (exact ? exact(row)===q : !q || props.search(row).toLowerCase().includes(q)))
})
const pages = computed(() => Math.max(1, Math.ceil(results.value.length/pageSize)))
const page = computed(() => Math.min(requestedPage.value,pages.value))
const start = computed(() => (page.value-1)*pageSize)
</script>

<template>
  <section class="panel">
    <div class="owner-bar">
      <h2>{{ title }} <span class="meta">{{ results.length }}</span></h2>
      <slot name="action" />
    </div>
    <div class="owner-filters">
      <input type="search" aria-label="Поиск" :placeholder="placeholder" v-model="query" autocomplete="off">
      <slot name="filters"/>
      <select aria-label="Статус" v-model="selected">
        <option value="">Все статусы</option>
        <option v-for="(caption,key) in states" :key="key" :value="key">{{ caption }}</option>
      </select>
    </div>
    <slot name="info"/>
    <article v-for="row in results.slice(start,start+pageSize)" :key="row.id" class="owner-row">
      <slot :row="row"/>
    </article>
    <p v-if="!results.length" class="owner-empty">
      {{ query || selected ? 'Ничего не найдено. Попробуйте изменить поиск или статус.' : 'Здесь пока нет записей.' }}
    </p>
    <div v-if="pages>1" class="inline owner-nav">
      <button class="quiet" aria-label="Предыдущая страница" :disabled="page===1" @click="requestedPage=page-1"><Icon name="back"/></button>
      <span class="meta">{{ start+1 }}–{{ Math.min(start+pageSize,results.length) }} из {{ results.length }}</span>
      <button class="quiet" aria-label="Следующая страница" :disabled="page===pages" @click="requestedPage=page+1"><Icon name="next"/></button>
    </div>
  </section>
</template>

<style lang="scss" scoped>
.owner-filters {
  margin:16px 0;display:flex;flex-wrap:wrap;gap:10px;
  input {flex:1 1 235px;padding:8px 12px;font-size:.94rem}
  select,:slotted(select) {max-width:100%;min-height:40px}
}
.owner-nav {justify-content:center;margin-top:12px}
@media (max-width:600px) {
  .owner-filters {display:grid;grid-template-columns:minmax(0,1fr)}
}
</style>
