const settings = new WeakMap()
export function setSubtitleEntities(video, value) {
  settings.set(video, value)
  video.dispatchEvent?.(new Event('subtitleentitieschange'))
}
export function getSubtitleEntities(video) {
  return settings.get(video) || { mode: 'off', characters: [] }
}
export function entityParts(text, characters, mode = 'individual', language = '') {
  if (mode === 'off') return [{ text }]
  const chinese = /^zh(?:-|$)/i.test(language)
  const names = new Map()
  for (const character of characters.filter((c) => c.confirmed)) {
    for (const raw of [
      character.name_ja,
      character.name_zh,
      character.name_en,
      ...(character.aliases || []),
      ...(chinese ? character.zh_aliases || [] : []),
    ]) {
      const name = (raw || '').replace(/(?:さん|ちゃん|くん|先生|様)$/u, '')
      if (!name) continue
      if (names.has(name) && names.get(name)?.id !== character.id) names.set(name, null)
      else if (!names.has(name)) names.set(name, character)
    }
  }
  const candidates = [...names.keys()]
    .filter((n) => names.get(n))
    .sort((a, b) => b.length - a.length)
  const parts = []
  let start = 0,
    index = 0
  while (index < text.length) {
    const name = candidates.find(
      (n) =>
        text.startsWith(n, index) &&
        (!/^[a-z0-9]/i.test(n) ||
          (!/[a-z0-9]/i.test(text[index - 1] || '') &&
            !/[a-z0-9]/i.test(text[index + n.length] || '')))
    )
    if (!name) {
      index++
      continue
    }
    if (index > start) parts.push({ text: text.slice(start, index) })
    const character = names.get(name)
    parts.push({
      text: chinese ? character.name_zh || name : name,
      id: character.id,
      color: mode === 'uniform' ? 0 : character.color,
    })
    index += name.length
    start = index
  }
  if (start < text.length) parts.push({ text: text.slice(start) })
  // Keep spacing outside the colored span; preserve existing whitespace and line breaks.
  return parts.flatMap((part, i) => {
    if (!part.id) return [part]
    const before = parts[i - 1]?.text || ''
    const after = parts[i + 1]?.text || ''
    return [
      ...(/\s$/u.test(before) || parts[i - 1]?.id ? [] : [{ text: ' ' }]),
      part,
      ...(/^\s/u.test(after) ? [] : [{ text: ' ' }]),
    ]
  })
}
export function renderEntityText(element, text, characters, mode, language = '') {
  element.textContent = ''
  for (const part of entityParts(text, characters, mode, language)) {
    const span = element.ownerDocument.createElement('span')
    span.textContent = part.text
    if (part.id) span.className = `subtitle-person-${part.color}`
    element.append(span)
  }
}
