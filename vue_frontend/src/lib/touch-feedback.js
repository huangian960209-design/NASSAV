import { isPhoneLayout } from './tablet-layout.js'

/** 手指移動超過這個距離就當成滑動，取消按下效果。 */
export const PRESS_MOVE_CANCEL_PX = 10

/** 先等一下再顯示，避免滑動一開始閃一下。 */
export const PRESS_ARM_MS = 45

/** 點太快時仍把按下狀態留到肉眼能看見。 */
export const PRESS_MIN_VISIBLE_MS = 90

/** 矮於這個高度才震動，避免滑卡片或影片時也震。 */
export const HAPTIC_MAX_HEIGHT_PX = 72

const TARGET_SELECTOR = [
  'button',
  'a[href]',
  'summary',
  'label',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="option"]',
  '.nav-item',
  '.actor-card',
  '.genre-card',
  '.series-card',
  '.publisher-card',
  '.collection-card',
  '.cursor-pointer',
].join(',')

const FIELD_SELECTOR = 'input:not([type="checkbox"]):not([type="radio"]), textarea, select'

const SKIP_SELECTOR = [
  'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"])',
  'textarea',
  'select',
  '[contenteditable="true"]',
  '[role="slider"]',
  '.touch-none',
  '[data-touch-feedback="off"]',
].join(',')

/**
 * @param {number} dx
 * @param {number} dy
 * @param {number} [limit]
 */
export function movementCancelsPress(dx, dy, limit = PRESS_MOVE_CANCEL_PX) {
  return dx * dx + dy * dy > limit * limit
}

/**
 * @param {number} height
 * @param {string} [pointerType]
 */
export function hapticAllowed(height, pointerType = 'touch') {
  if (pointerType === 'mouse') return false
  return height > 0 && height <= HAPTIC_MAX_HEIGHT_PX
}

/**
 * @param {number} shownAt
 * @param {number} now
 * @param {number} [minVisible]
 */
export function releaseDelay(shownAt, now, minVisible = PRESS_MIN_VISIBLE_MS) {
  if (!shownAt) return minVisible
  return Math.max(0, minVisible - (now - shownAt))
}

/**
 * @param {EventTarget | null} start
 * @returns {HTMLElement | null}
 */
export function resolveTouchTarget(start) {
  const el = start instanceof Element ? start : start instanceof Node ? start.parentElement : null
  if (!el?.closest) return null
  if (el.closest(SKIP_SELECTOR)) return null
  const target = el.closest(TARGET_SELECTOR)
  if (!(target instanceof HTMLElement)) return null
  if (target.closest('[data-touch-feedback="off"]')) return null
  if (target.matches(':disabled') || target.getAttribute('aria-disabled') === 'true') return null
  if (target.tagName === 'LABEL' && target.querySelector(FIELD_SELECTOR)) return null
  return target
}

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function transitionIncludesScale(property) {
  return property.split(',').some((part) => {
    const name = part.trim()
    return name === 'all' || name === 'scale' || name === 'transform'
  })
}

/**
 * @param {HTMLElement} el
 */
function playRelease(el) {
  if (typeof el.animate !== 'function' || prefersReducedMotion()) return
  const style = getComputedStyle(document.documentElement)
  const easing = style.getPropertyValue('--spring-press').trim() || 'ease-out'
  const duration = Number.parseFloat(style.getPropertyValue('--spring-press-ms')) || 208
  const keyframes = [
    { scale: 0.97, filter: 'brightness(0.92)' },
    { scale: 1, filter: 'brightness(1)' },
  ]
  try {
    el.animate(keyframes, { duration, easing, fill: 'none' })
  } catch {
    try {
      el.animate(keyframes, {
        duration,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'none',
      })
    } catch {
      // 不支援 Web Animations 時，拿掉 class 就回到原狀。
    }
  }
}

/**
 * @param {HTMLElement} el
 */
/**
 * @param {HTMLElement} el
 */
function applyPress(el) {
  el.classList.add('touch-press')
  if (prefersReducedMotion()) el.classList.add('touch-press-still')
}

/**
 * @param {HTMLElement} el
 */
function releaseElement(el) {
  const ownsScale = transitionIncludesScale(getComputedStyle(el).transitionProperty)
  const still = el.classList.contains('touch-press-still')
  if (!ownsScale && !still) playRelease(el)
  el.classList.remove('touch-press', 'touch-press-still')
}

function pulseHaptic() {
  try {
    navigator.vibrate?.(12)
  } catch {
    // 權限或舊瀏覽器不提供震動時略過。
  }
}

/**
 * 在文件上監聽觸控，給手機版的按鈕、連結與卡片按下回饋。
 * @param {Window} [target]
 * @returns {() => void}
 */
export function installTouchFeedback(target = window) {
  const doc = target.document
  if (!doc || doc.documentElement.dataset.touchFeedback === 'on') return () => {}
  doc.documentElement.dataset.touchFeedback = 'on'

  /** @type {PressSession | null} */
  let session = null

  /**
   * @typedef {object} PressSession
   * @property {HTMLElement} el
   * @property {number} x
   * @property {number} y
   * @property {number} pointerId
   * @property {number} shownAt
   * @property {number} timer
   */

  /**
   * @param {PressSession} current
   */
  function dropTimer(current) {
    if (!current.timer) return
    target.clearTimeout(current.timer)
    current.timer = 0
  }

  /**
   * @param {PressSession} current
   */
  function show(current) {
    current.timer = 0
    if (session !== current) return
    applyPress(current.el)
    current.shownAt = target.performance?.now?.() ?? Date.now()
  }

  /**
   * @param {PressSession} current
   */
  function release(current) {
    current.timer = 0
    if (session?.el === current.el) return
    releaseElement(current.el)
  }

  /**
   * @param {'up' | 'cancel'} reason
   */
  function finish(reason) {
    const current = session
    if (!current) return
    session = null
    dropTimer(current)
    if (!current.shownAt) {
      if (reason !== 'up') return
      applyPress(current.el)
      current.shownAt = target.performance?.now?.() ?? Date.now()
      current.timer = target.setTimeout(() => release(current), PRESS_MIN_VISIBLE_MS)
      return
    }
    const now = target.performance?.now?.() ?? Date.now()
    const wait = reason === 'up' ? releaseDelay(current.shownAt, now) : 0
    current.timer = target.setTimeout(() => release(current), wait)
  }

  /** @param {PointerEvent} event */
  function onPointerDown(event) {
    if (!isPhoneLayout()) return
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    if (session) finish('cancel')
    const el = resolveTouchTarget(event.target)
    if (!el) return
    const next = {
      el,
      x: event.clientX,
      y: event.clientY,
      pointerId: event.pointerId,
      shownAt: 0,
      timer: 0,
    }
    session = next
    next.timer = target.setTimeout(() => show(next), PRESS_ARM_MS)
    if (!prefersReducedMotion()) {
      const height = el.getBoundingClientRect().height
      if (hapticAllowed(height, event.pointerType)) pulseHaptic()
    }
  }

  /** @param {PointerEvent} event */
  function onPointerMove(event) {
    if (!session || event.pointerId !== session.pointerId) return
    if (!movementCancelsPress(event.clientX - session.x, event.clientY - session.y)) return
    finish('cancel')
  }

  /** @param {PointerEvent} event */
  function onPointerUp(event) {
    if (!session || event.pointerId !== session.pointerId) return
    finish('up')
  }

  /** @param {PointerEvent} event */
  function onPointerCancel(event) {
    if (!session || event.pointerId !== session.pointerId) return
    finish('cancel')
  }

  doc.addEventListener('pointerdown', onPointerDown, true)
  doc.addEventListener('pointermove', onPointerMove, true)
  doc.addEventListener('pointerup', onPointerUp, true)
  doc.addEventListener('pointercancel', onPointerCancel, true)

  return () => {
    if (session) finish('cancel')
    doc.removeEventListener('pointerdown', onPointerDown, true)
    doc.removeEventListener('pointermove', onPointerMove, true)
    doc.removeEventListener('pointerup', onPointerUp, true)
    doc.removeEventListener('pointercancel', onPointerCancel, true)
    delete doc.documentElement.dataset.touchFeedback
  }
}
