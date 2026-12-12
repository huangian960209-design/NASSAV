/**
 * 平板套用手機版時，html 會帶 data-layout="mobile"。
 * 寬度媒體查詢仍看實際視窗，所以在這裡把「手機才會中」的規則另抄一份掛到這個屬性，
 * 並讓「比手機寬才會中」的規則在這個屬性存在時失效。
 * 手機本身不會帶這個屬性，原本的媒體查詢維持不變。
 */

const PHONE_WIDTH_PX = 390

const WIDTH_FACT =
  /(?:\b(min|max)-width\s*:\s*|\bwidth\s*(<=|>=|<|>)\s*)([\d.]+)(px|rem|em)\b/gi

export function splitTopLevelCommas(value) {
  const parts = []
  let depth = 0
  let start = 0
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index]
    if (char === '(') depth += 1
    else if (char === ')') depth = Math.max(0, depth - 1)
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, index).trim())
      start = index + 1
    }
  }
  const tail = value.slice(start).trim()
  if (tail) parts.push(tail)
  return parts
}

function lengthToPx(raw, unit) {
  const number = Number(raw)
  if (!Number.isFinite(number)) return null
  const normalized = unit.toLowerCase()
  if (normalized === 'px') return number
  if (normalized === 'rem' || normalized === 'em') return number * 16
  return null
}

function widthFacts(query) {
  const facts = []
  for (const match of query.matchAll(WIDTH_FACT)) {
    const px = lengthToPx(match[3], match[4])
    if (px == null) continue
    const operator = match[1] || match[2]
    if (operator === 'max' || operator === '<' || operator === '<=') {
      facts.push({ type: 'max', px: operator === '<' ? px - 0.01 : px })
    } else {
      facts.push({ type: 'min', px: operator === '>' ? px + 0.01 : px })
    }
  }
  return facts
}

/** @returns {'mobile' | 'desktop' | 'ignore'} */
export function classifyWidthQuery(query) {
  const facts = widthFacts(query)
  if (!facts.length) return 'ignore'
  const mins = facts.filter((fact) => fact.type === 'min')
  const maxes = facts.filter((fact) => fact.type === 'max')
  const minPx = mins.length ? Math.max(...mins.map((fact) => fact.px)) : 0
  const maxPx = maxes.length ? Math.min(...maxes.map((fact) => fact.px)) : Number.POSITIVE_INFINITY
  if (minPx > PHONE_WIDTH_PX) return 'desktop'
  if (PHONE_WIDTH_PX >= minPx && PHONE_WIDTH_PX <= maxPx) return 'mobile'
  return 'ignore'
}

function insideKeyframes(rule) {
  let parent = rule.parent
  while (parent) {
    if (parent.type === 'atrule' && String(parent.name).includes('keyframes')) return true
    parent = parent.parent
  }
  return false
}

export function prefixMobileSelector(selector) {
  const value = selector.trim()
  if (value.includes('[data-layout="mobile"]')) return value
  if (value === 'html' || value === ':root') return 'html[data-layout="mobile"]'
  if (value.startsWith('html')) return value.replace(/^html/, 'html[data-layout="mobile"]')
  return `html[data-layout="mobile"] ${value}`
}

export function prefixDesktopSelector(selector) {
  const value = selector.trim()
  if (value.includes(':not([data-layout="mobile"])')) return value
  if (value === 'html' || value === ':root') return 'html:not([data-layout="mobile"])'
  if (value.startsWith('html')) return value.replace(/^html/, 'html:not([data-layout="mobile"])')
  return `html:not([data-layout="mobile"]) ${value}`
}

function transformSelectors(atRule, mapSelector) {
  atRule.walkRules((rule) => {
    if (insideKeyframes(rule)) return
    rule.selectors = rule.selectors.map(mapSelector)
  })
}

function placeBefore(parent, next, node) {
  if (next) next.before(node)
  else parent.append(node)
}

function rewriteAtRule(atRule) {
  if (!atRule.params || !atRule.parent) return
  const parts = splitTopLevelCommas(atRule.params)
  const keep = []
  const desktop = []
  let hasMobile = false
  for (const part of parts) {
    const kind = classifyWidthQuery(part)
    if (kind === 'desktop') desktop.push(part)
    else {
      keep.push(part)
      if (kind === 'mobile') hasMobile = true
    }
  }
  if (!hasMobile && desktop.length === 0) return

  const parent = atRule.parent
  const next = atRule.next()

  if (hasMobile) {
    const mobileCopy = atRule.clone()
    transformSelectors(mobileCopy, prefixMobileSelector)
    for (const node of [...(mobileCopy.nodes || [])]) placeBefore(parent, next, node)
  }

  if (desktop.length > 0) {
    const desktopCopy = atRule.clone()
    desktopCopy.params = desktop.join(', ')
    transformSelectors(desktopCopy, prefixDesktopSelector)
    placeBefore(parent, next, desktopCopy)
  }

  if (keep.length > 0) atRule.params = keep.join(', ')
  else atRule.remove()
}

export default function tabletLayoutMedia() {
  return {
    postcssPlugin: 'tablet-layout-media',
    Once(root) {
      const targets = []
      root.walkAtRules((atRule) => {
        if (atRule.name === 'media' || atRule.name === 'container') targets.push(atRule)
      })
      for (const atRule of targets.reverse()) rewriteAtRule(atRule)
    },
  }
}

tabletLayoutMedia.postcss = true
