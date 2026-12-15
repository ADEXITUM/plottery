<script setup lang="ts">
import type {TableBlock} from '../data/model'
const props=defineProps<{table:TableBlock}>()
function column(add:boolean){
  for(const row of props.table.cells)add?row.push(''):row.pop()
}
</script>
<template>
  <section class="cells">
    <div class="inline">
      <strong>Строки · {{table.cells.length}}</strong>
      <button class="quiet" aria-label="Удалить последнюю строку" :disabled="table.cells.length<=1" @click="table.cells.pop()">−</button>
      <button class="quiet" aria-label="Добавить строку" :disabled="table.cells.length>=14" @click="table.cells.push(table.cells[0].map(()=>''))">+</button>
    </div>
    <div class="inline">
      <strong>Столбцы · {{table.cells[0].length}}</strong>
      <button class="quiet" aria-label="Удалить последний столбец" :disabled="table.cells[0].length<=1" @click="column(false)">−</button>
      <button class="quiet" aria-label="Добавить столбец" :disabled="table.cells[0].length>=6" @click="column(true)">+</button>
    </div>
    <div class="scroll">
      <div v-for="(row,i) in table.cells" :key="i" class="cell-row">
        <input v-for="(_,j) in row" :key="j" v-model="row[j]" :aria-label="'Ячейка '+(i+1)+', '+(j+1)" maxlength="120" :placeholder="i?'…':'Заголовок'">
      </div>
    </div>
  </section>
</template>
<style scoped>
.cells{display:grid;min-width:0;gap:8px;font-size:.9rem}
.inline strong{margin-right:auto}
.inline button{padding:4px 10px}
.scroll{overflow:auto;max-height:340px;padding:4px}
.cell-row{display:flex;gap:3px;margin-bottom:3px}
.cell-row input{padding:7px;flex:1;min-width:100px}
.cell-row:first-child input{font-weight:600;background:var(--tint)}
</style>
