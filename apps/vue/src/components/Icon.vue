<script setup lang="ts">
defineProps<{name:keyof typeof paths}>()
const paths={
  table:'M3 4h18v16H3z M3 9h18M3 14h18M10 4v16',
  mic:'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8',
  clipboard:'M9 3h6v4H9zM9 5H5v16h14V5h-4M9 12h6m-6 4h4',
  spark:'m10 5 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6ZM18 2v6m-3-3h6M19 17v4m-2-2h4',
  clock:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 6v6l4 2',
  pause:'M8 5h2v14H8zM14 5h2v14h-2z',
  play:'M7 4v16l13-8Z',
  stop:'M5 5h14v14H5z',
  trash:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  bell:'M4 17h16l-2-3V9a6 6 0 0 0-12 0v5ZM10 20a2.5 2.5 0 0 0 4 0M3 3l18 18',
  pages:'M8 3h12v15H8zM4 7v14h12M11 8h6m-6 4h6',
  undo:'M9 5 4 10l5 5m-5-5h10a5 5 0 0 1 0 10h-2',
  redo:'m15 5 5 5-5 5m5-5H10a5 5 0 0 0 0 10h2',
  refresh:'M20 5v5h-5M4 19v-5h5M5.1 9a7.4 7.4 0 0 1 12.3-3l2.5 3.1M4.1 14.9l2.5 3.1A7.4 7.4 0 0 0 18.9 15',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM9 9a3 3 0 0 1 6 0c0 2-3 2-3 5m0 3h.01',
  image:'M3 4h18v16H3z M3 16l5-5 4 4 4-6 5 6 M8 8h.1',
  diagram:'M2 3h8v6H2z M14 15h8v6h-8z M6 9v7h5m-2-2 2 2-2 2',
  fraction:'M4 12h16 M10 5l2-2v5m-2 0h4 M10 17q1-3 4-1c1 2-2 3-4 5h5',
  graph:'M4 3v17h17 M6 15l5-6 4 3 5-7',
  insert:'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 17h7m-3.5-3.5v7',
  pen:'m4 17 1-4L15.5 2.5l4 4L9 17l-5 1Zm9-12 4 4M4 21h16',
  page:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7m-7 4h7',
  plot:'M4 5h16v8H4z M7 13v7h10v-7 M9 8h6m-3 0v3',
  user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21c0-9 16-9 16 0',
  sun:'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon:'M20.5 14A9 9 0 0 1 10 3a9 9 0 1 0 10.5 11Z',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',back:'m14 5-7 7 7 7',next:'m10 5 7 7-7 7'
}
</script>
<template><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path :d="paths[name]"/></svg></template>
