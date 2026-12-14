<script setup lang="ts">
const studio=defineModel<boolean>({required:true})
</script>
<template>
  <fieldset class="layout-choice">
    <legend>Макет редактора</legend>
    <div class="section-switch">
      <button v-for="left in [true,false]" :key="String(left)" :aria-pressed="studio===left" @click="studio=left">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="2"/>
          <rect :x="left?5:14" y="7" width="5" height="10" rx="1" fill="currentColor" stroke="none"/>
        </svg>
        {{left?'Студия':'Классика'}}
      </button>
    </div>
  </fieldset>
</template>
<style scoped>
.layout-choice{margin:16px 0}
</style>
