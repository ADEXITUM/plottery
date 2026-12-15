<script setup lang="ts">
import {computed} from 'vue'
const props=defineProps<{text:string}>()
const rows=computed(()=>props.text.split('\n').map(line=>{
  const m=/^\s*(\d{1,3}[.)]|[•●▪◦‒–—-])\s+(.+)$/u.exec(line)
  return m?{label:m[1],value:m[2]}:{label:'',value:line}
}))
</script>
<template>
  <div class="excerpt">
    <div v-for="(row,i) in rows" :key="i" :class="{item:row.label,heading:row.value.endsWith(':')}">
      <span v-if="row.label" class="marker">{{row.label}}</span><span>{{row.value}}</span>
    </div>
  </div>
</template>
<style scoped>
.excerpt{display:grid;gap:5px;padding:10px 12px;line-height:1.5;font-size:.88rem;color:var(--text);background:var(--bg);border-radius:8px;max-height:260px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
.item{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:7px}
.marker{color:var(--muted);font-variant-numeric:tabular-nums;min-width:1em;text-align:right}
.heading{font-weight:600}
</style>
