<script setup>
defineProps({ name: { type: String, default: 'manage' } })
const paths = {
  restore: 'M3 10a9 9 0 1 1 2 8M3 4v6h6M12 7v5l3 2',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  manage: 'M4 5h16v14H4zM7 9h10M7 13h6',
  generate: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z',
  advanced: 'M4 7h16M4 17h16M8 4v6M16 14v6',
  segment: 'M4 6h16M4 12h7M4 18h16M16 9l-3 3 3 3',
  clock: 'M12 8v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
  format: 'M4 6h16M4 12h12M4 18h8M18 14v7m-3-3 3 3 3-3',
  people:
    'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M14 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M17 4a4 4 0 0 1 0 7M20 21v-2a4 4 0 0 0-3-4',
  import: 'M12 3v12m-4-4 4 4 4-4M4 15v6h16v-6',
  refresh: 'M20 7v5h-5M4 17v-5h5M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1',
}
</script>
<template>
  <svg
    class="w-4 h-4 shrink-0"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path :d="paths[name] || paths.manage" />
  </svg>
</template>
