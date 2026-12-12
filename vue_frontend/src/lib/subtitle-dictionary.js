import { entityParts } from './subtitle-entities.js'

export function personLabel(person) {
  return person.name_zh || person.name_ja || person.name_en || '未命名人物'
}
export function removeDictionaryPerson(book, id, exclude = false) {
  const person = book.characters.find((item) => item.id === id)
  if (!person) return book
  const excluded = [...(book.excluded || [])]
  if (exclude) {
    const entry = Object.fromEntries(
      ['id', 'name_ja', 'name_zh', 'name_en', 'aliases'].map((key) => [key, person[key]])
    )
    entry.source = 'user-deletion'
    const previous = excluded.findIndex((item) => item.id === id)
    if (previous >= 0) excluded.splice(previous, 1)
    excluded.push(entry)
  }
  return { ...book, characters: book.characters.filter((item) => item.id !== id), excluded }
}
export function restoreExcludedPerson(book, id) {
  return { ...book, excluded: (book.excluded || []).filter((item) => item.id !== id) }
}
export function filterPeople(characters, query = '', status = 'all') {
  const needle = query.trim().normalize('NFKC').toLocaleLowerCase()
  return characters.filter(
    (person) =>
      (status === 'all' || person.confirmed === (status === 'confirmed')) &&
      (!needle ||
        [person.name_ja, person.name_zh, person.name_en, ...(person.aliases || [])].some((value) =>
          (value || '').normalize('NFKC').toLocaleLowerCase().includes(needle)
        ))
  )
}
export function mergePeople(characters, sourceId, targetId) {
  const source = characters.find((person) => person.id === sourceId)
  const target = characters.find((person) => person.id === targetId)
  if (!source || !target || sourceId === targetId) return characters
  // The surviving ID, names, confirmation and color retain their original meaning.
  const aliases = [
    ...new Set(
      [...target.aliases, source.name_ja, source.name_zh, source.name_en, ...source.aliases].filter(
        Boolean
      )
    ),
  ]
  return characters
    .filter((person) => person.id !== sourceId)
    .map((person) => (person.id === targetId ? { ...person, aliases } : person))
}
export function personOccurrences(video, person) {
  const records = new Map()
  for (const node of video?.querySelectorAll?.('track[data-nassav-subtitle]') || []) {
    for (const cue of Array.from(node.track?.cues || [])) {
      if (
        !Number.isFinite(cue.startTime) ||
        !Number.isFinite(cue.endTime) ||
        typeof cue.text !== 'string'
      )
        continue
      if (
        !entityParts(cue.text, [{ ...person, confirmed: true }]).some(
          (part) => part.id === person.id
        )
      )
        continue
      const key = `${cue.startTime}:${cue.endTime}:${cue.text}`
      records.set(key, { start: cue.startTime, text: cue.text })
    }
  }
  return [...records.values()].sort((a, b) => a.start - b.start)
}
export function subtitleOperationLabel(operation) {
  return (
    {
      generate: '生成字幕',
      regenerate: '完整重新生成',
      retranslate: '重新翻譯',
      entities: '人名辨識',
      punctuate: '標點清理',
      reflow: '字幕換行最佳化',
      resegment: '智慧斷句',
      segment_only: '智慧斷句',
      realign: '時間軸校準',
      optimize: '智慧斷句與時間軸校準',
      restore: '還原字幕',
    }[operation] || '字幕處理'
  )
}
