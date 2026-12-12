export function subtitleCarouselOptions(options = []) {
  const choices = [{ value: '', label: '關閉字幕' }]
  const seen = new Set([''])
  for (const option of options) {
    if (!option || typeof option.value !== 'string' || !option.label || seen.has(option.value))
      continue
    seen.add(option.value)
    choices.push(option)
  }
  return choices
}

export function subtitleCarouselRelease(index, count, offset, width) {
  const distance = Math.min(1, Math.abs(offset) / Math.max(1, width))
  const step = Math.round(distance) * (offset < 0 ? 1 : -1)
  return Math.max(0, Math.min(Math.max(0, count - 1), index + step))
}
