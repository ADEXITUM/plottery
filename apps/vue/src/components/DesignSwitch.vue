<script setup lang="ts">
const enabled=defineModel<boolean>({required:true})
</script>
<template>
  <button type="button" class="design-switch" :aria-pressed="enabled" title="Новый дизайн" @click="enabled=!enabled">
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 3H4a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1ZM3 8h18M9 8v13"/></svg>
    <span>Новый дизайн</span><i aria-hidden="true"/>
  </button>
</template>
<style scoped>
.design-switch{display:inline-flex;align-items:center;gap:8px;font-size:.85rem;font-weight:600;white-space:nowrap;padding:8px 4px}
i{display:block;width:30px;height:18px;padding:3px;background:var(--muted);border-radius:20px}
i::before{display:block;content:"";width:12px;height:12px;border-radius:50%;background:white}
[aria-pressed=true] i{background:#275aed}
[aria-pressed=true] i::before{transform:translateX(12px)}
.icon{display:none}
@media(max-width:780px){
  .user-tools .icon{display:block}
  .user-tools .design-switch{gap:4px}
  .user-tools span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
}
@media(max-width:360px){
  .user-tools .design-switch i{display:none}
  .user-tools [aria-pressed=true] .icon{color:var(--accent)}
}
</style>
