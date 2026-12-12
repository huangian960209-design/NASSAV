<script setup>
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'
const props = defineProps({
  show: Boolean,
  title: { type: String, required: true },
  wide: Boolean,
  closeDisabled: Boolean,
})
const emit = defineEmits(['update:show'])
const dialog = ref(null)
const titleId = useId()
let returnFocus
function close() {
  if (props.closeDisabled) return
  emit('update:show', false)
}
watch(
  () => props.show,
  async (show) => {
    await nextTick()
    if (show) {
      returnFocus = document.activeElement
      if (!dialog.value.open) dialog.value.showModal()
    } else {
      dialog.value?.close()
      returnFocus?.focus?.()
    }
  }
)
onBeforeUnmount(() => {
  dialog.value?.close()
  returnFocus?.focus?.()
})
</script>
<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="subtitle-dialog"
      :class="{ 'subtitle-dialog-wide': wide }"
      :aria-labelledby="titleId"
      @cancel.prevent="close"
      @close="show && close()"
      @click="$event.target === dialog && close()"
    >
      <div class="subtitle-dialog-heading">
        <h2 :id="titleId">{{ title }}</h2>
        <button
          type="button"
          class="subtitle-button"
          aria-label="關閉視窗"
          :disabled="closeDisabled"
          @click="close"
        >
          關閉
        </button>
      </div>
      <div class="subtitle-dialog-body"><slot /></div>
    </dialog>
  </Teleport>
</template>
