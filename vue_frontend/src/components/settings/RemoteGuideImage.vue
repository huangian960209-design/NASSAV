<script setup>
defineProps({ step: Number, title: String, instruction: String, image: String })
</script>

<template>
  <figure class="remote-guide-image">
    <details v-if="image">
      <summary>展開操作截圖</summary>
      <img :src="image" :alt="title + '操作截圖'" />
    </details>
    <svg
      v-else
      class="w-full h-32 text-accent-primary"
      viewBox="0 0 400 120"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      role="img"
      :aria-label="title + '操作路徑示意'"
    >
      <rect x="32" y="20" width="82" height="56" rx="6" />
      <path d="M73 76v16H52m21 0h21M125 48h52m-10-8 10 8-10 8M270 48h52m-10-8 10 8-10 8" />
      <circle cx="224" cy="48" r="30" />
      <rect x="334" y="14" width="36" height="72" rx="6" />
      <text x="224" y="55" text-anchor="middle" stroke="none" fill="currentColor" font-size="20">
        {{ step + 1 }}
      </text>
      <text x="73" y="112" text-anchor="middle" stroke="none" fill="currentColor" font-size="12">
        電腦
      </text>
      <text x="224" y="112" text-anchor="middle" stroke="none" fill="currentColor" font-size="12">
        {{ title }}
      </text>
      <text x="352" y="112" text-anchor="middle" stroke="none" fill="currentColor" font-size="12">
        手機
      </text>
    </svg>
    <figcaption>
      <strong>操作 {{ step + 1 }}</strong> · {{ instruction
      }}<small v-if="!image" class="block text-muted"
        >操作路徑示意，非第三方網站截圖。官方實際介面請依下方連結確認。</small
      >
    </figcaption>
  </figure>
</template>
