<script setup lang="ts">
import Icon from '../components/Icon.vue'
defineProps<{count:number;index:number;description:string;bottom?:boolean}>()
const emit=defineEmits<{turn:[index:number]}>()
</script>
<template>
  <div class="sheet-navigation" :class="{'bottom-navigation':bottom}">
        <div v-if="count>1" class="pager" aria-label="Навигация по страницам">
          <button :disabled="!index" :aria-label="bottom?'Назад на страницу':'Предыдущая страница'" @click="emit('turn',index-1)"><Icon name="back"/></button>
          <label>Стр. <input :aria-label="bottom?'Перейти к странице':'Номер страницы'" type="number" :value="index+1" min="1" :max="count" @change="emit('turn',Number(($event.target as HTMLInputElement).value)-1); ($event.target as HTMLInputElement).value=String(index+1)"> из {{count}}</label>
          <button :disabled="index>=count-1" :aria-label="bottom?'Дальше на страницу':'Следующая страница'" @click="emit('turn',index+1)"><Icon name="next"/></button>
        </div>
    <span class="sheet-description">{{description}}</span>
    <slot/>
  </div>
</template>
