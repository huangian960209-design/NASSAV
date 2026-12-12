<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'

const props = defineProps({
  show: {
    type: Boolean,
    default: false,
  },
  file: {
    type: File,
    default: null,
  },
})

const emit = defineEmits(['confirm', 'cancel', 'update:show'])

const VIEWPORT_SIZE = 320
const OUTPUT_SIZE = 640
const imageUrl = ref('')
const imageElement = ref(null)
const naturalWidth = ref(0)
const naturalHeight = ref(0)
const zoom = ref(1)
const offsetX = ref(0)
const offsetY = ref(0)
const processing = ref(false)
const loadError = ref('')
const dragging = ref(false)
const dragStart = ref({ x: 0, y: 0, offsetX: 0, offsetY: 0 })

const baseScale = computed(() => {
  if (!naturalWidth.value || !naturalHeight.value) return 1
  return Math.max(
    VIEWPORT_SIZE / naturalWidth.value,
    VIEWPORT_SIZE / naturalHeight.value
  )
})

const displayWidth = computed(() => naturalWidth.value * baseScale.value * zoom.value)
const displayHeight = computed(() => naturalHeight.value * baseScale.value * zoom.value)

const imageStyle = computed(() => ({
  width: `${displayWidth.value}px`,
  height: `${displayHeight.value}px`,
  transform: `translate(-50%, -50%) translate(${offsetX.value}px, ${offsetY.value}px)`,
}))

watch(
  () => [props.show, props.file],
  async ([show, file]) => {
    revokeImageUrl()
    resetCrop()
    if (!show || !file) return

    imageUrl.value = URL.createObjectURL(file)
    await nextTick()
  },
  { immediate: true }
)

watch(zoom, () => constrainOffsets())

onBeforeUnmount(() => {
  revokeImageUrl()
  document.body.style.overflow = ''
})

watch(
  () => props.show,
  (show) => {
    document.body.style.overflow = show ? 'hidden' : ''
  },
  { immediate: true }
)

function resetCrop() {
  naturalWidth.value = 0
  naturalHeight.value = 0
  zoom.value = 1
  offsetX.value = 0
  offsetY.value = 0
  loadError.value = ''
  dragging.value = false
}

function revokeImageUrl() {
  if (!imageUrl.value) return
  URL.revokeObjectURL(imageUrl.value)
  imageUrl.value = ''
}

function onImageLoad(event) {
  const image = event.target
  imageElement.value = image
  naturalWidth.value = image.naturalWidth
  naturalHeight.value = image.naturalHeight
  constrainOffsets()
}

function onImageError() {
  loadError.value = '無法載入這張圖片'
}

function constrainOffsets() {
  const maxX = Math.max(0, (displayWidth.value - VIEWPORT_SIZE) / 2)
  const maxY = Math.max(0, (displayHeight.value - VIEWPORT_SIZE) / 2)
  offsetX.value = Math.min(maxX, Math.max(-maxX, offsetX.value))
  offsetY.value = Math.min(maxY, Math.max(-maxY, offsetY.value))
}

function onPointerDown(event) {
  if (!naturalWidth.value) return
  event.currentTarget.setPointerCapture(event.pointerId)
  dragging.value = true
  dragStart.value = {
    x: event.clientX,
    y: event.clientY,
    offsetX: offsetX.value,
    offsetY: offsetY.value,
  }
}

function onPointerMove(event) {
  if (!dragging.value) return
  offsetX.value = dragStart.value.offsetX + event.clientX - dragStart.value.x
  offsetY.value = dragStart.value.offsetY + event.clientY - dragStart.value.y
  constrainOffsets()
}

function onPointerUp(event) {
  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId)
  }
  dragging.value = false
}

function close() {
  if (processing.value) return
  emit('update:show', false)
  emit('cancel')
}

async function confirmCrop() {
  if (!imageElement.value || !naturalWidth.value || processing.value) return
  processing.value = true

  try {
    const scale = baseScale.value * zoom.value
    const sourceSize = VIEWPORT_SIZE / scale
    const sourceX =
      (naturalWidth.value - sourceSize) / 2 - offsetX.value / scale
    const sourceY =
      (naturalHeight.value - sourceSize) / 2 - offsetY.value / scale

    const canvas = document.createElement('canvas')
    canvas.width = OUTPUT_SIZE
    canvas.height = OUTPUT_SIZE
    const context = canvas.getContext('2d')
    if (!context) throw new Error('瀏覽器不支援圖片裁切')

    context.drawImage(
      imageElement.value,
      sourceX,
      sourceY,
      sourceSize,
      sourceSize,
      0,
      0,
      OUTPUT_SIZE,
      OUTPUT_SIZE
    )

    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result)
          else reject(new Error('圖片裁切失敗'))
        },
        'image/jpeg',
        0.92
      )
    })

    emit(
      'confirm',
      new File([blob], 'actor-avatar.jpg', {
        type: 'image/jpeg',
        lastModified: Date.now(),
      })
    )
    emit('update:show', false)
  } finally {
    processing.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="dialog">
      <div
        v-if="show"
        class="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        @click.self="close"
      >
        <section
          class="w-full max-w-md rounded-xl border border-white/10 bg-[var(--bg-secondary)] p-5 shadow-lg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="avatar-crop-title"
        >
          <div class="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 id="avatar-crop-title" class="text-lg font-semibold text-[var(--text-primary)]">
                裁切封面照片
              </h2>
              <p class="mt-1 text-sm text-[var(--text-muted)]">拖曳圖片調整位置</p>
            </div>
            <button
              type="button"
              class="rounded-lg p-2 text-[var(--text-muted)] transition-colors hover:bg-white/5 hover:text-[var(--text-primary)]"
              aria-label="關閉"
              :disabled="processing"
              @click="close"
            >
              <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>

          <div
            class="relative mx-auto h-80 w-80 max-w-full touch-none overflow-hidden rounded-lg bg-[var(--bg-primary)] select-none"
            :class="dragging ? 'cursor-grabbing' : 'cursor-grab'"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
          >
            <img
              v-if="imageUrl"
              ref="imageElement"
              :src="imageUrl"
              alt="待裁切照片"
              class="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              :style="imageStyle"
              draggable="false"
              @load="onImageLoad"
              @error="onImageError"
            />
            <div
              class="pointer-events-none absolute inset-0 border border-white/30 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.35)]"
            />
            <div
              v-if="loadError"
              class="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-[var(--accent-danger)]"
            >
              {{ loadError }}
            </div>
          </div>

          <label class="mt-5 flex items-center gap-3 text-sm text-[var(--text-secondary)]">
            <svg class="h-4 w-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M21 21l-4.35-4.35m1.35-5.65a7 7 0 11-14 0 7 7 0 0114 0zM11 8v6m-3-3h6"
              />
            </svg>
            <input
              v-model.number="zoom"
              type="range"
              min="1"
              max="3"
              step="0.01"
              class="w-full accent-[var(--accent-primary)]"
              aria-label="縮放圖片"
            />
          </label>

          <div class="mt-5 flex justify-end gap-3">
            <button
              type="button"
              class="rounded-lg px-4 py-2 text-sm text-[var(--text-secondary)] transition-colors hover:bg-white/5 hover:text-[var(--text-primary)]"
              :disabled="processing"
              @click="close"
            >
              取消
            </button>
            <button
              type="button"
              class="tw-btn-primary px-5 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
              :disabled="processing || !naturalWidth || Boolean(loadError)"
              @click="confirmCrop"
            >
              {{ processing ? '處理中…' : '套用並上傳' }}
            </button>
          </div>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>
