import { nextTick, onMounted, onUnmounted, watch } from 'vue'

const FALLBACK_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)'

function readDurationMs(raw) {
  const match = raw.trim().match(/^(-?\d*\.?\d+)(ms|s)?$/i)
  if (!match) return 0
  const amount = Number(match[1])
  if (!Number.isFinite(amount)) return 0
  return match[2]?.toLowerCase() === 's' ? amount * 1000 : amount
}

function readMotion(el) {
  const style = getComputedStyle(el)
  const easing = style.getPropertyValue('--spring-pane').trim() || FALLBACK_EASING
  const duration = readDurationMs(style.getPropertyValue('--spring-pane-ms'))
  return { easing, duration }
}

function isRowButton(button, container) {
  if (!(button instanceof HTMLButtonElement)) return false
  if (!container.contains(button)) return false
  if (button.getAttribute('role') === 'menuitem') return false
  if (button.closest('[data-sliding-glass-ignore], [role="menu"]')) return false
  return true
}

function buttonFromPoint(container, event) {
  const hit = event.target instanceof Element ? event.target.closest('button') : null
  if (isRowButton(hit, container)) return hit

  const buttons = container.querySelectorAll('button')
  for (const button of buttons) {
    if (!isRowButton(button, container)) continue
    const rect = button.getBoundingClientRect()
    if (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    ) {
      return button
    }
  }
  return null
}

/**
 * 在容器內用一塊玻璃標出目標：位置走 translate、拉伸走 scale，
 * 兩者都在合成線程上跑，不觸發版面重排。玻璃本身 pointer-events: none。
 *
 * mode "active"：跟著 activeSelector 的選中項。
 * mode "hover"：跟著指標在同一組 button 之間滑動，離開整組才消失。
 */
export function useSlidingGlass({
  containerRef,
  glassRef,
  activeSelector,
  trigger,
  ready,
  mode = 'active',
}) {
  let lastPoint = null
  let currentTarget = null
  let resizeObserver = null
  let animations = []
  let canAnimate = !ready
  const hover = mode === 'hover'

  ready?.then(() => {
    canAnimate = true
    if (!hover) nextTick(() => placeActive({ animate: false }))
  })

  function cancelAnimations() {
    for (const animation of animations) animation.cancel()
    animations = []
  }

  function hide() {
    const glass = glassRef.value
    cancelAnimations()
    if (glass) glass.style.opacity = '0'
    lastPoint = null
    currentTarget = null
    const container = containerRef.value
    if (container) container.style.cursor = ''
  }

  function placeOn(target, { animate }) {
    const container = containerRef.value
    const glass = glassRef.value
    if (!container || !glass || !target) return

    const moving = animations.some((animation) => animation.playState === 'running')
    if (!animate && moving) return

    const containerRect = container.getBoundingClientRect()
    const rect = target.getBoundingClientRect()
    const containerStyle = getComputedStyle(container)
    const borderLeft = Number.parseFloat(containerStyle.borderLeftWidth) || 0
    const borderTop = Number.parseFloat(containerStyle.borderTopWidth) || 0
    // 庫別切換會把選單 translate 出裁切區。玻璃若跟著飛行中的矩形走，
    // 會停在側欄頂端，動畫結束後也不再重算。這裡扣掉祖先的平移，改對準落點。
    let shiftX = 0
    let shiftY = 0
    let node = target
    while (node && node !== container) {
      const transform = getComputedStyle(node).transform
      if (transform && transform !== 'none') {
        const matrix = new DOMMatrixReadOnly(transform)
        shiftX += matrix.m41
        shiftY += matrix.m42
      }
      node = node.parentElement
    }
    const x = rect.left - shiftX - containerRect.left + container.scrollLeft - borderLeft
    const y = rect.top - shiftY - containerRect.top + container.scrollTop - borderTop

    glass.style.width = `${rect.width}px`
    glass.style.height = `${rect.height}px`
    glass.style.borderRadius = getComputedStyle(target).borderRadius
    glass.style.translate = `${x}px ${y}px`
    glass.style.opacity = '1'
    currentTarget = target

    const { easing, duration } = readMotion(glass)
    const from = lastPoint
    lastPoint = { x, y }
    cancelAnimations()

    const samePoint = from && from.x === x && from.y === y
    if (!animate || !from || samePoint || duration <= 0 || !glass.animate) return

    const dx = x - from.x
    const dy = y - from.y
    const horizontal = Math.abs(dx) >= Math.abs(dy)
    const distance = horizontal ? Math.abs(dx) : Math.abs(dy)
    const basis = horizontal ? rect.width : rect.height
    const stretch = 1 + Math.min(distance / Math.max(basis, 1), 5) * 0.28
    const scale = horizontal ? `${stretch} 0.96` : `0.96 ${stretch}`
    const motion = { duration, easing }

    try {
      animations = [
        glass.animate(
          [{ translate: `${from.x}px ${from.y}px` }, { translate: `${x}px ${y}px` }],
          motion
        ),
        glass.animate(
          [
            { scale: '1 1', offset: 0 },
            { scale, offset: 0.35 },
            { scale: '1 1', offset: 1 },
          ],
          { duration, easing: 'ease-out' }
        ),
      ]
    } catch {
      animations = [
        glass.animate(
          [{ translate: `${from.x}px ${from.y}px` }, { translate: `${x}px ${y}px` }],
          { duration, easing: FALLBACK_EASING }
        ),
      ]
    }
  }

  function placeActive({ animate }) {
    const container = containerRef.value
    if (!container) return
    const target = container.querySelector(activeSelector)
    if (!target) {
      hide()
      return
    }
    placeOn(target, { animate })
  }

  function onPointer(event) {
    const container = containerRef.value
    if (!container) return
    if (
      event.target instanceof Element &&
      event.target.closest('[data-sliding-glass-ignore], [role="menu"]')
    ) {
      return
    }
    const button = buttonFromPoint(container, event)
    if (!button) return
    container.style.cursor = button.disabled ? 'not-allowed' : ''
    if (button === currentTarget) return
    placeOn(button, { animate: lastPoint !== null && canAnimate })
  }

  function onPointerLeave() {
    hide()
  }

  if (!hover && trigger) {
    watch(trigger, () => nextTick(() => placeActive({ animate: canAnimate })), { flush: 'post' })
  }

  onMounted(() => {
    const container = containerRef.value
    if (!hover) {
      nextTick(() => placeActive({ animate: false }))
    }
    if (typeof ResizeObserver !== 'undefined' && container) {
      resizeObserver = new ResizeObserver(() => {
        if (hover) {
          if (currentTarget?.isConnected) placeOn(currentTarget, { animate: false })
          return
        }
        placeActive({ animate: false })
      })
      resizeObserver.observe(container)
    }
    if (hover && container) {
      container.addEventListener('pointerover', onPointer)
      container.addEventListener('pointermove', onPointer)
      container.addEventListener('pointerleave', onPointerLeave)
    }
  })

  onUnmounted(() => {
    const container = containerRef.value
    cancelAnimations()
    resizeObserver?.disconnect()
    if (hover && container) {
      container.removeEventListener('pointerover', onPointer)
      container.removeEventListener('pointermove', onPointer)
      container.removeEventListener('pointerleave', onPointerLeave)
    }
  })

  return {
    refresh: () => {
      if (hover) {
        hide()
        return
      }
      cancelAnimations()
      placeActive({ animate: false })
    },
  }
}
