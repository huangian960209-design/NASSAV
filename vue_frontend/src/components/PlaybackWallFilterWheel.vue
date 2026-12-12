<script setup>
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  FAN_BLEED,
  FAN_VIEW,
  WHEEL_SLOTS,
  WHEEL_VIEW,
  fanPetals,
  fanReachPath,
  petalAnchor,
  petalLift,
  petalPath,
} from '../lib/wheel-wedge.js'
import {
  CAST_SIZE_CHOICES,
  fanFilterValue,
  resetFanCells,
  stepFanCell,
  WHEEL_DOWNLOAD_CHOICES,
} from '../lib/wheel-options.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  downloadFilter: { type: String, default: 'downloaded' },
  regionFilter: { type: String, default: '' },
  actorFilter: { type: String, default: '' },
  genreFilter: { type: String, default: '' },
  publisherFilter: { type: String, default: '' },
  seriesFilter: { type: String, default: '' },
  genreMatch: { type: String, default: 'any' },
  regions: { type: Array, default: () => [] },
  actorOptions: { type: Array, default: () => [] },
  genreOptions: { type: Array, default: () => [] },
  publisherOptions: { type: Array, default: () => [] },
  seriesOptions: { type: Array, default: () => [] },
  downloadChoices: { type: Array, default: () => WHEEL_DOWNLOAD_CHOICES },
  wheelSlots: { type: Array, default: undefined },
  castFilter: { type: String, default: '' },
  castChoices: { type: Array, default: () => CAST_SIZE_CHOICES },
})

const emit = defineEmits([
  'update:open',
  'update:downloadFilter',
  'update:regionFilter',
  'update:actorFilter',
  'update:genreFilter',
  'update:publisherFilter',
  'update:seriesFilter',
  'update:genreMatch',
  'update:castFilter',
])

const WHEEL_STEP = 48
const FAN_KINDS = ['region', 'actor', 'genre', 'publisher', 'series']
const carry = { download: 0, region: 0 }

function blankFan() {
  return ['', null, null, null]
}

function blankLocks() {
  return [false, false, false, false]
}

const fanValues = ref(Object.fromEntries(FAN_KINDS.map((kind) => [kind, blankFan()])))
const fanLocks = ref(Object.fromEntries(FAN_KINDS.map((kind) => [kind, blankLocks()])))
const fanTick = ref(Object.fromEntries(FAN_KINDS.map((kind) => [kind, [1, 1, 1, 1]])))
const fanPick = ref(Object.fromEntries(FAN_KINDS.map((kind) => [kind, 0])))
const tick = ref({ download: 1, region: 1 })
const hoveredId = ref('')
const hoveredFan = ref(-1)
const rootRef = ref(null)
const offset = ref({ x: 0, y: 0 })
const wheelScale = ref(1)
const dragging = ref(false)
const WHEEL_SCALE_MIN = 0.7
const WHEEL_SCALE_MAX = 1.35
const WHEEL_SCALE_STEP = 0.2
const DRAG_THRESHOLD = 5
const FAN_HOLD_MS = 420
let drag = null
let blockClick = false
let fanHold = 0

const wheelStyle = computed(() => ({
  '--wheel-x': `${offset.value.x}px`,
  '--wheel-y': `${offset.value.y}px`,
  '--wheel-scale': String(wheelScale.value),
}))

const activeSlots = computed(() => (props.wheelSlots?.length ? props.wheelSlots : WHEEL_SLOTS))
const downloadChoices = computed(() =>
  props.downloadChoices.length ? props.downloadChoices : WHEEL_DOWNLOAD_CHOICES
)
const castChoices = computed(() =>
  props.castChoices.length ? props.castChoices : CAST_SIZE_CHOICES
)
const castStatusLabel = computed(
  () => castChoices.value.find((item) => item.value === (props.castFilter || ''))?.label || '全部'
)
const downloadLabel = computed(
  () =>
    downloadChoices.value.find((item) => item.value === props.downloadFilter)?.label || '已下載'
)
const regionChoices = computed(() => {
  const seen = new Set([''])
  const regions = []
  for (const name of props.regions) {
    const label = String(name || '').trim()
    if (!label || seen.has(label)) continue
    seen.add(label)
    regions.push({ value: label, label })
  }
  return [{ value: '', label: '全部' }, ...regions]
})

const optionLists = computed(() => ({
  region: regionChoices.value,
  actor: props.actorOptions,
  genre: props.genreOptions,
  publisher: props.publisherOptions,
  series: props.seriesOptions,
}))

const filterValues = computed(() => ({
  region: props.regionFilter,
  actor: props.actorFilter,
  genre: props.genreFilter,
  publisher: props.publisherFilter,
  series: props.seriesFilter,
}))

function optionList(kind) {
  return optionLists.value[kind] || []
}

function currentValue(kind) {
  return filterValues.value[kind] || ''
}

function slotLabel(slot) {
  if (slot.kind === 'download') return downloadLabel.value
  if (slot.kind === 'cast') {
    if (hoveredId.value === slot.id) return slot.title
    if (!props.castFilter) return slot.title
    return castStatusLabel.value
  }
  if (hoveredId.value === slot.id) return slot.title
  const value = currentValue(slot.kind)
  if (!value) return slot.title
  const labels = value
    .split(',')
    .filter(Boolean)
    .map((part) => optionList(slot.kind).find((item) => item.value === part)?.label || part)
  return labels.join('、') || slot.title
}

const slots = computed(() =>
  activeSlots.value.map((slot) => {
    const lift = petalLift(slot.center)
    const value =
      slot.kind === 'download'
        ? props.downloadFilter
        : slot.kind === 'cast'
          ? props.castFilter
          : currentValue(slot.kind)
    return {
      ...slot,
      d: petalPath(slot.center, activeSlots.value.length),
      anchor: petalAnchor(slot.center),
      liftStyle: {
        '--lift-x': `${lift.x.toFixed(2)}px`,
        '--lift-y': `${lift.y.toFixed(2)}px`,
      },
      label: slotLabel(slot),
      active: slot.kind !== 'download' && Boolean(value),
      quiet: slot.kind !== 'download' && slot.kind !== 'region' && !value,
    }
  })
)

const CAST_FAN_SPREAD = 92

function castFan(slot) {
  const choices = castChoices.value
  const count = choices.length || 1
  const petals = fanPetals(slot.center, count, CAST_FAN_SPREAD)
  return {
    id: slot.id,
    kind: slot.kind,
    bridge: fanReachPath(slot.center, count, CAST_FAN_SPREAD),
    cells: petals.map((petal, index) => {
      const option = choices[index]
      return {
        ...petal,
        index,
        option,
        locked: false,
        current: (option?.value || '') === (props.castFilter || ''),
        selects: true,
        wide: String(option?.label || '').length > 2,
        liftStyle: {
          '--lift-x': `${petalLift(petal.center).x.toFixed(2)}px`,
          '--lift-y': `${petalLift(petal.center).y.toFixed(2)}px`,
        },
      }
    }),
  }
}

function fanOption(kind, value) {
  if (value == null) return null
  if (!value) return { value: '', label: '全部' }
  return optionList(kind).find((item) => item.value === value) || { value, label: value }
}

const openFan = computed(() => {
  const slot = slots.value.find((item) => item.id === hoveredId.value && item.kind !== 'download')
  if (!slot) return null
  if (slot.kind === 'cast') return castFan(slot)
  const locks = fanLocks.value[slot.kind] || blankLocks()
  const visible = (fanValues.value[slot.kind] || blankFan()).map((value) => fanOption(slot.kind, value))
  const petals = fanPetals(slot.center, visible.length || 1)
  return {
    id: slot.id,
    kind: slot.kind,
    bridge: fanReachPath(slot.center, visible.length || 1),
    cells: petals.map((petal, index) => {
      const option = visible[index]
      return {
        ...petal,
        index,
        option,
        locked: Boolean(locks[index] && option),
        current: Boolean(option),
        liftStyle: {
          '--lift-x': `${petalLift(petal.center).x.toFixed(2)}px`,
          '--lift-y': `${petalLift(petal.center).y.toFixed(2)}px`,
        },
      }
    }),
  }
})

const paintedSlots = computed(() => {
  const list = slots.value.slice()
  const index = list.findIndex((slot) => slot.id === hoveredId.value)
  if (index < 0) return list
  const [slot] = list.splice(index, 1)
  list.push(slot)
  return list
})

const paintedFan = computed(() => {
  const cells = openFan.value?.cells || []
  const raised = hoveredFan.value
  if (raised < 0) return cells
  const list = cells.slice()
  const index = list.findIndex((cell) => cell.index === raised)
  if (index < 0) return list
  const [cell] = list.splice(index, 1)
  list.push(cell)
  return list
})

function labelStyle(slot) {
  const raised = hoveredId.value === slot.id && hoveredFan.value < 0
  return {
    ...slot.anchor,
    ...slot.liftStyle,
    transform: raised
      ? 'translate(calc(-50% + var(--lift-x)), calc(-50% + var(--lift-y)))'
      : 'translate(-50%, -50%)',
  }
}

function fanLabelStyle(cell) {
  const raised = hoveredFan.value === cell.index
  return {
    ...cell.anchor,
    transform: raised
      ? 'translate(calc(-50% + var(--lift-x)), calc(-50% + var(--lift-y)))'
      : 'translate(-50%, -50%)',
    ...cell.liftStyle,
  }
}

function onSlotEnter(id) {
  window.clearTimeout(fanHold)
  hoveredId.value = id
  hoveredFan.value = -1
}

function onFanEnter(id, index) {
  onSlotEnter(id)
  hoveredFan.value = index
}

function onFanLeave(event, id, index) {
  const next = event.relatedTarget
  const staying =
    next instanceof Element &&
    next.closest(`[data-slot="${id}"]`) &&
    next.closest(`[data-fan-index="${index}"]`)
  if (!staying && hoveredFan.value === index) hoveredFan.value = -1
  onSlotLeave(event, id)
}

function onSlotLeave(event, id) {
  const next = event.relatedTarget
  if (next instanceof Element && next.closest(`[data-slot="${id}"]`)) return
  window.clearTimeout(fanHold)
  fanHold = window.setTimeout(() => {
    if (hoveredId.value === id) {
      hoveredId.value = ''
      hoveredFan.value = -1
    }
  }, FAN_HOLD_MS)
}

onUnmounted(() => {
  window.clearTimeout(fanHold)
})

function emitFilter(kind, value) {
  const event = {
    region: 'update:regionFilter',
    actor: 'update:actorFilter',
    genre: 'update:genreFilter',
    publisher: 'update:publisherFilter',
    series: 'update:seriesFilter',
  }[kind]
  if (event) emit(event, value)
}

function rememberFilter(kind, value) {
  const normalized = value || ''
  const cells = fanValues.value[kind] || blankFan()
  if (fanFilterValue(cells) === normalized) return
  if (!normalized) {
    const kept = cells.findIndex((item) => item === '')
    const index = kept >= 0 ? kept : (fanPick.value[kind] ?? 0)
    const next = [null, null, null, null]
    next[index] = ''
    fanValues.value = { ...fanValues.value, [kind]: next }
    return
  }
  const parts = normalized
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const next = [null, null, null, null]
  parts.slice(0, 4).forEach((part, index) => {
    next[index] = part
  })
  fanValues.value = { ...fanValues.value, [kind]: next }
}

function stepFan(kind, index, direction) {
  const locked = fanLocks.value[kind] || blankLocks()
  if (locked[index]) return
  const previous = fanValues.value[kind] || blankFan()
  const next = stepFanCell(optionList(kind), previous, index, direction, locked)
  const nextLocks = locked.map(
    (flag, cellIndex) =>
      Boolean(flag) && next[cellIndex] != null && next[cellIndex] === previous[cellIndex]
  )
  const ticks = (fanTick.value[kind] || [1, 1, 1, 1]).slice()
  ticks[index] = direction
  tick.value = { ...tick.value, [kind]: direction }
  fanTick.value = { ...fanTick.value, [kind]: ticks }
  fanValues.value = { ...fanValues.value, [kind]: next }
  fanLocks.value = { ...fanLocks.value, [kind]: nextLocks }
  fanPick.value = { ...fanPick.value, [kind]: index }
  emitFilter(kind, fanFilterValue(next))
}

function selectCast(value) {
  const next = value || ''
  if (next === (props.castFilter || '')) return
  const list = castChoices.value.map((item) => item.value)
  const from = Math.max(0, list.indexOf(props.castFilter || ''))
  const to = Math.max(0, list.indexOf(next))
  tick.value = { ...tick.value, cast: to >= from ? 1 : -1 }
  emit('update:castFilter', next)
}

function cycle(kind, direction) {
  tick.value = { ...tick.value, [kind]: direction }
  if (kind === 'cast') {
    const list = castChoices.value.map((item) => item.value)
    const index = Math.max(0, list.indexOf(props.castFilter || ''))
    emit('update:castFilter', list[(index + direction + list.length) % list.length])
    return
  }
  if (kind === 'download') {
    const list = downloadChoices.value.map((item) => item.value)
    const index = Math.max(0, list.indexOf(props.downloadFilter))
    emit('update:downloadFilter', list[(index + direction + list.length) % list.length])
    return
  }
  stepFan(kind, fanPick.value[kind] ?? 0, direction)
}

watch(
  () => [
    props.regionFilter,
    props.actorFilter,
    props.genreFilter,
    props.publisherFilter,
    props.seriesFilter,
  ],
  () => {
    FAN_KINDS.forEach((kind) => rememberFilter(kind, currentValue(kind)))
  }
)

function wheelPixels(event) {
  if (event.deltaMode === 1) return event.deltaY * 16
  if (event.deltaMode === 2) return event.deltaY * 800
  return event.deltaY
}

function onHubWheel(event) {
  const delta = wheelPixels(event)
  if (!delta) return
  const step = delta > 0 ? -WHEEL_SCALE_STEP : WHEEL_SCALE_STEP
  const next = Math.min(WHEEL_SCALE_MAX, Math.max(WHEEL_SCALE_MIN, wheelScale.value + step))
  wheelScale.value = Math.round(next * 100) / 100
}

function onWheel(event) {
  const host = event.target?.closest?.('[data-kind]')
  const kind = host?.dataset?.kind
  if (!kind || kind === 'reserved') return
  const fanIndex = host?.dataset?.fanIndex
  const key = fanIndex == null ? kind : `${kind}:${fanIndex}`
  carry[key] = (carry[key] || 0) + wheelPixels(event)
  if (Math.abs(carry[key]) < WHEEL_STEP) return
  const direction = carry[key] > 0 ? 1 : -1
  carry[key] = 0
  if (fanIndex == null || kind === 'download' || kind === 'cast') {
    cycle(kind, direction)
    return
  }
  stepFan(kind, Number(fanIndex), direction)
}

function onFanClick(kind, index) {
  if (blockClick) return
  if (kind === 'cast') {
    selectCast(castChoices.value[index]?.value || '')
    return
  }
  const value = fanValues.value[kind]?.[index]
  if (value == null) return
  const locks = (fanLocks.value[kind] || blankLocks()).slice()
  locks[index] = !locks[index]
  fanLocks.value = { ...fanLocks.value, [kind]: locks }
}

function sameFan(left, right) {
  return left.every((value, index) => (value ?? null) === (right[index] ?? null))
}

function onResetFan(kind) {
  if (kind === 'cast') {
    if (!props.castFilter) return
    tick.value = { ...tick.value, cast: -1 }
    emit('update:castFilter', '')
    return
  }
  if (!FAN_KINDS.includes(kind)) return
  const locked = fanLocks.value[kind] || blankLocks()
  const previous = (fanValues.value[kind] || blankFan()).slice()
  const next = resetFanCells(previous, locked)
  if (sameFan(previous, next)) return
  const ticks = (fanTick.value[kind] || [1, 1, 1, 1]).slice()
  next.forEach((value, index) => {
    if ((value ?? null) !== (previous[index] ?? null)) ticks[index] = -1
  })
  fanTick.value = { ...fanTick.value, [kind]: ticks }
  tick.value = { ...tick.value, [kind]: -1 }
  fanValues.value = { ...fanValues.value, [kind]: next }
  const kept = next.findIndex((value) => value != null)
  if (kept >= 0) fanPick.value = { ...fanPick.value, [kind]: kept }
  emitFilter(kind, fanFilterValue(next))
}

function onKey(kind, direction) {
  cycle(kind, direction)
}

function trackDrag(listening) {
  const method = listening ? 'addEventListener' : 'removeEventListener'
  window[method]('pointermove', onDragMove)
  window[method]('pointerup', onDragEnd)
  window[method]('pointercancel', onDragEnd)
}

function onDragDown(event) {
  if (event.button !== 0 || drag) return
  const root = rootRef.value
  const parent = root?.parentElement
  if (!root || !parent) return
  const bounds = parent.getBoundingClientRect()
  const limit = props.open
    ? root.getBoundingClientRect()
    : root.querySelector('.wheel-hub')?.getBoundingClientRect() || root.getBoundingClientRect()
  drag = {
    id: event.pointerId,
    x: event.clientX,
    y: event.clientY,
    ox: offset.value.x,
    oy: offset.value.y,
    minX: bounds.left - limit.left,
    maxX: bounds.right - limit.right,
    minY: bounds.top - limit.top,
    maxY: bounds.bottom - limit.bottom,
    moved: false,
    captured: false,
  }
  trackDrag(true)
}

function onDragMove(event) {
  if (!drag || event.pointerId !== drag.id) return
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
  drag.moved = true
  if (!drag.captured) {
    drag.captured = true
    const root = rootRef.value
    try {
      root?.setPointerCapture(event.pointerId)
    } catch {
      // Window listeners still track the drag when capture is unavailable.
    }
  }
  dragging.value = true
  window.clearTimeout(fanHold)
  hoveredId.value = ''
  hoveredFan.value = -1
  offset.value = {
    x: drag.ox + Math.min(drag.maxX, Math.max(drag.minX, dx)),
    y: drag.oy + Math.min(drag.maxY, Math.max(drag.minY, dy)),
  }
}

function onDragEnd(event) {
  if (!drag || event.pointerId !== drag.id) return
  const moved = drag.moved
  drag = null
  dragging.value = false
  trackDrag(false)
  if (!moved) return
  blockClick = true
  window.setTimeout(() => {
    blockClick = false
  }, 0)
}

function fanSlideClass(kind, index) {
  return (fanTick.value[kind]?.[index] ?? 1) > 0 ? 'from-below' : 'from-above'
}

function onGenreMatchToggle() {
  if (blockClick) return
  emit('update:genreMatch', props.genreMatch === 'all' ? 'any' : 'all')
}

function onHubClick() {
  if (blockClick) {
    blockClick = false
    return
  }
  emit('update:open', !props.open)
}
</script>

<template>
  <aside
    ref="rootRef"
    class="wall-wheel"
    :class="{ 'is-dragging': dragging }"
    :style="wheelStyle"
    @pointerdown.stop
    @wheel.stop
  >
    <div
      class="wheel-rotor"
      :class="{ 'is-open': open }"
      :inert="!open"
      @wheel="onWheel"
      @pointerdown="onDragDown"
      @pointermove="onDragMove"
      @pointerup="onDragEnd"
      @pointercancel="onDragEnd"
    >
      <div class="wheel-halo glass-surface" aria-hidden="true" />
      <svg
        class="wheel-svg"
        :viewBox="`${-FAN_BLEED} ${-FAN_BLEED} ${FAN_VIEW} ${FAN_VIEW}`"
        :style="{ width: `${(FAN_VIEW / WHEEL_VIEW) * 100}%`, height: `${(FAN_VIEW / WHEEL_VIEW) * 100}%` }"
        role="group"
        aria-label="篩選輪盤"
      >
        <g
          v-for="slot in paintedSlots"
          :key="slot.id"
          class="wheel-slot"
          :class="{
            'is-live': slot.kind === 'download' || slot.kind === 'region' || slot.active,
            'is-union': slot.kind === 'genre' && props.genreMatch !== 'all',
            'is-intersect': slot.kind === 'genre' && props.genreMatch === 'all',
            'is-raised': hoveredId === slot.id && hoveredFan < 0,
          }"
          :data-kind="slot.kind"
          :data-slot="slot.id"
          :style="slot.liftStyle"
          @pointerenter="onSlotEnter(slot.id)"
          @pointerleave="onSlotLeave($event, slot.id)"
          @click.stop="slot.kind === 'genre' && onGenreMatchToggle()"
          @contextmenu.prevent.stop="onResetFan(slot.kind)"
        >
          <path class="wheel-petal" :d="slot.d" />
        </g>
        <path
          v-if="openFan"
          class="wheel-fan-reach"
          :d="openFan.bridge"
          :data-kind="openFan.kind"
          :data-slot="openFan.id"
          @pointerenter="onSlotEnter(openFan.id)"
          @pointerleave="onSlotLeave($event, openFan.id)"
          @contextmenu.prevent.stop="onResetFan(openFan.kind)"
        />
        <g
          v-for="cell in paintedFan"
          :key="`${openFan?.id}-fan-${cell.index}`"
          class="wheel-fan"
          :class="{
            'is-current': cell.current,
            'is-blank': !cell.option,
            'is-raised': hoveredFan === cell.index,
          }"
          :data-kind="openFan.kind"
          :data-slot="openFan.id"
          :data-fan-index="cell.index"
          :style="cell.liftStyle"
          @pointerenter="onFanEnter(openFan.id, cell.index)"
          @pointerleave="onFanLeave($event, openFan.id, cell.index)"
          @pointerdown.stop
          @click.stop="cell.option && onFanClick(openFan.kind, cell.index)"
          @contextmenu.prevent.stop="onResetFan(openFan.kind)"
        >
          <path class="wheel-fan-petal" :d="cell.d" />
        </g>
      </svg>
      <div
        v-for="slot in slots"
        :key="`${slot.id}-label`"
        class="wheel-label"
        :class="{
          'is-raised': hoveredId === slot.id && hoveredFan < 0,
          'is-quiet': slot.quiet,
          'is-genre': slot.kind === 'genre',
        }"
        :data-kind="slot.kind"
        :data-slot="slot.id"
        :style="labelStyle(slot)"
        role="group"
        tabindex="0"
        :aria-label="
          slot.kind === 'genre'
            ? `類別：${slot.label}。目前為${props.genreMatch === 'all' ? '交集' : '聯集'}，按一下切換。滾輪或上下鍵換條件，右鍵回到初始`
            : slot.kind === 'cast'
              ? `人數：${castStatusLabel}。滾輪或上下鍵切換，右鍵回到全部`
              : `${slot.title}：${slot.label}。滾輪或上下鍵切換，右鍵回到初始`
        "
        title="滾輪切換，右鍵回到初始"
        @pointerenter="onSlotEnter(slot.id)"
        @pointerleave="onSlotLeave($event, slot.id)"
        @click.stop="slot.kind === 'genre' && onGenreMatchToggle()"
        @contextmenu.prevent.stop="onResetFan(slot.kind)"
        @keydown.up.prevent="onKey(slot.kind, -1)"
        @keydown.down.prevent="onKey(slot.kind, 1)"
      >
        <span class="wheel-label-slide">
          <span
            :key="slot.label"
            class="wheel-label-text"
            :class="tick[slot.kind] > 0 ? 'from-below' : 'from-above'"
          >
            {{ slot.label }}
          </span>
        </span>
      </div>
      <template
        v-for="cell in paintedFan"
        :key="`${openFan?.id}-fan-label-${cell.index}`"
      >
      <button
        v-if="cell.option"
        type="button"
        class="wheel-fan-label"
        :class="{
          'is-current': cell.current,
          'is-locked': cell.locked,
          'is-raised': hoveredFan === cell.index,
          'is-wide': cell.wide,
        }"
        :data-kind="openFan.kind"
        :data-slot="openFan.id"
        :data-fan-index="cell.index"
        :style="fanLabelStyle(cell)"
        :aria-pressed="cell.selects ? cell.current : cell.locked"
        :aria-label="
          cell.selects
            ? cell.current
              ? `已選擇 ${cell.option.label}。右鍵回到全部`
              : `選擇 ${cell.option.label}。右鍵回到全部`
            : cell.locked
              ? `已鎖定 ${cell.option.label}。右鍵清除未鎖定的格子`
              : `鎖定 ${cell.option.label}。右鍵回到初始`
        "
        :title="
          cell.selects
            ? '按一下選擇，右鍵回到全部'
            : cell.locked
              ? '已鎖定，右鍵清除未鎖定的格子'
              : '按一下鎖定，右鍵回到初始'
        "
        @pointerenter="onFanEnter(openFan.id, cell.index)"
        @pointerleave="onFanLeave($event, openFan.id, cell.index)"
        @pointerdown.stop
        @click.stop="onFanClick(openFan.kind, cell.index)"
        @contextmenu.prevent.stop="onResetFan(openFan.kind)"
      >
        <svg
          v-if="cell.locked"
          class="h-3.5 w-3.5"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          aria-hidden="true"
        >
          <rect x="4.5" y="9" width="11" height="7.2" rx="1.4" />
          <path stroke-linecap="round" d="M7 9V6.7a3 3 0 0 1 6 0V9" />
        </svg>
        <span class="wheel-fan-slide">
          <span
            :key="cell.option.value"
            class="wheel-label-text"
            :class="fanSlideClass(openFan.kind, cell.index)"
          >
            {{ cell.option.label }}
          </span>
        </span>
      </button>
      </template>
    </div>
    <button
      type="button"
      class="wheel-hub glass-surface-strong"
      :aria-expanded="open"
      :aria-label="`${open ? '收合' : '篩選'}，滾輪調整輪盤大小`"
      title="滾輪調整大小"
      @wheel.prevent="onHubWheel"
      @pointerdown="onDragDown"
      @pointermove="onDragMove"
      @pointerup="onDragEnd"
      @pointercancel="onDragEnd"
      @click="onHubClick"
    >
      <svg
        class="h-4 w-4"
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        aria-hidden="true"
      >
        <path stroke-linecap="round" d="M3 5h14M3 10h14M3 15h14" />
      </svg>
      <span>{{ open ? '收合' : '篩選' }}</span>
    </button>
  </aside>
</template>

<style scoped>
.wall-wheel {
  position: absolute;
  top: 50%;
  left: 1rem;
  z-index: 20;
  width: 21.25rem;
  height: 21.25rem;
  transform: translate(var(--wheel-x, 0px), calc(-50% + var(--wheel-y, 0px))) scale(var(--wheel-scale, 1));
  pointer-events: none;
  touch-action: none;
}

.wheel-rotor {
  position: absolute;
  inset: 0;
  transform: scale(0.34);
  transform-origin: center;
  opacity: 0;
  pointer-events: none;
  transition:
    transform var(--spring-pane-ms) var(--spring-pane),
    opacity 180ms linear;
}

.wheel-rotor.is-open {
  transform: scale(1);
  opacity: 1;
  pointer-events: auto;
}

.wheel-halo {
  position: absolute;
  inset: 0.35rem;
  border-radius: 9999px;
  cursor: grab;
}

.wheel-svg {
  position: absolute;
  top: 50%;
  left: 50%;
  overflow: visible;
  transform: translate(-50%, -50%);
}

.wheel-petal {
  fill: color-mix(in srgb, var(--bg-secondary) 92%, transparent);
  stroke: color-mix(in srgb, var(--text-muted) 22%, transparent);
  stroke-width: 1.25;
  stroke-linejoin: round;
}

.wheel-slot {
  transform-box: fill-box;
  transform-origin: center;
  transition:
    transform var(--spring-pane-ms) var(--spring-pane),
    filter var(--duration-normal) var(--ease-standard);
}

.wheel-slot.is-raised {
  z-index: 3;
  transform: translate(var(--lift-x), var(--lift-y)) scale(1.045);
  filter: drop-shadow(0 12px 14px color-mix(in srgb, var(--text-primary) 24%, transparent));
}

.wheel-slot.is-live {
  cursor: ns-resize;
}

.wheel-slot.is-live .wheel-petal {
  fill: var(--glass-pick-fill);
  stroke: color-mix(in srgb, var(--accent-primary-text) 62%, transparent);
  stroke-width: 1.75;
}

.wheel-slot.is-union .wheel-petal {
  fill: var(--glass-pick-fill);
  stroke: color-mix(in srgb, var(--accent-primary-text) 70%, transparent);
  stroke-width: 1.75;
}

.wheel-slot.is-intersect .wheel-petal {
  fill: transparent;
  stroke: color-mix(in srgb, var(--accent-primary-text) 82%, transparent);
  stroke-width: 2.4;
}

.wheel-label {
  position: absolute;
  z-index: 1;
  display: flex;
  width: 4.6rem;
  transform: translate(-50%, -50%);
  align-items: center;
  justify-content: center;
  color: var(--accent-primary-text);
  font-size: 0.8125rem;
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: 0.04em;
  text-align: center;
  cursor: ns-resize;
  user-select: none;
  transition: transform var(--spring-pane-ms) var(--spring-pane);
}

.wheel-label.is-quiet {
  color: var(--text-secondary);
}

.wheel-label.is-genre {
  cursor: pointer;
}

.wheel-label.is-raised {
  z-index: 3;
}

.wheel-fan-reach {
  fill: transparent;
  stroke: none;
  pointer-events: fill;
}

.wheel-fan {
  transform-box: fill-box;
  transform-origin: center;
  cursor: pointer;
  animation: wheel-fan-in 180ms linear;
  transition:
    transform var(--spring-pane-ms) var(--spring-pane),
    filter var(--duration-normal) var(--ease-standard);
}

.wheel-fan.is-raised {
  transform: translate(var(--lift-x), var(--lift-y)) scale(1.045);
  filter: drop-shadow(0 12px 14px color-mix(in srgb, var(--text-primary) 24%, transparent));
}

.wheel-fan-petal {
  fill: color-mix(in srgb, var(--bg-secondary) 94%, transparent);
  stroke: color-mix(in srgb, var(--text-muted) 22%, transparent);
  stroke-width: 1.25;
  stroke-linejoin: round;
}

.wheel-fan.is-current .wheel-fan-petal {
  fill: var(--glass-pick-fill);
  stroke: color-mix(in srgb, var(--accent-primary-text) 62%, transparent);
  stroke-width: 1.75;
}

.wheel-fan.is-blank {
  cursor: default;
}

.wheel-fan.is-blank .wheel-fan-petal {
  fill: color-mix(in srgb, var(--bg-secondary) 42%, transparent);
  stroke: color-mix(in srgb, var(--text-muted) 14%, transparent);
}

.wheel-fan-label {
  position: absolute;
  z-index: 4;
  display: flex;
  width: 3.6rem;
  transform: translate(-50%, -50%);
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.1rem;
  border: 0;
  background: transparent;
  color: var(--text-secondary);
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.15;
  text-align: center;
  cursor: pointer;
  user-select: none;
  transition: transform var(--spring-pane-ms) var(--spring-pane);
}

.wheel-fan-label.is-wide {
  width: 4.5rem;
}

.wheel-fan-label.is-current,
.wheel-fan-label.is-locked {
  color: var(--accent-primary-text);
}

.wheel-label:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--accent-primary) 72%, white);
  outline-offset: 3px;
  border-radius: 0.6rem;
}

.wheel-label-slide,
.wheel-fan-slide {
  display: block;
  width: 100%;
  overflow: hidden;
}

.wheel-label-text.from-below {
  animation: wheel-from-below 320ms var(--ease-standard);
}

.wheel-label-text.from-above {
  animation: wheel-from-above 320ms var(--ease-standard);
}

.wheel-hub {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 2;
  display: flex;
  width: 7.5rem;
  height: 7.5rem;
  transform: translate(-50%, -50%);
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.2rem;
  border: 0;
  border-radius: 9999px;
  background:
    radial-gradient(
      120% 78% at 50% 118%,
      color-mix(in srgb, var(--accent-primary) 46%, transparent),
      transparent 62%
    ),
    linear-gradient(180deg, var(--glass-sheen), transparent 48%),
    var(--glass-bg-strong);
  color: var(--text-secondary);
  font-size: 0.95rem;
  line-height: 1.2;
  cursor: grab;
  pointer-events: auto;
  user-select: none;
  touch-action: none;
  transition:
    transform var(--spring-press-ms) var(--spring-press),
    filter var(--duration-normal) var(--ease-standard);
}

.wheel-hub:hover {
  filter: brightness(1.04);
}

.wall-wheel:not(.is-dragging) .wheel-hub:active {
  transform: translate(-50%, -50%) scale(0.98);
}

.wall-wheel.is-dragging .wheel-hub,
.wall-wheel.is-dragging .wheel-rotor {
  cursor: grabbing;
}

.wheel-hub:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--accent-primary) 72%, white);
  outline-offset: 3px;
}

@keyframes wheel-fan-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

@keyframes wheel-from-below {
  from {
    opacity: 0;
    transform: translateY(1.35rem);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes wheel-from-above {
  from {
    opacity: 0;
    transform: translateY(-1.35rem);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 767px) {
  .wall-wheel {
    transform: translate(var(--wheel-x, 0px), calc(-50% + var(--wheel-y, 0px))) scale(0.72);
    transform-origin: left center;
  }
}

@media (prefers-reduced-motion: reduce) {
  .wheel-label-text.from-below,
  .wheel-label-text.from-above,
  .wheel-fan {
    animation: none;
  }

  .wheel-slot,
  .wheel-fan,
  .wheel-label,
  .wheel-fan-label {
    transition: none;
  }
}
</style>
