/** Map related-work API payloads to playback queue entries and display titles. */

/**
 * @param {Record<string, unknown>} item
 * @param {string} titleField
 * @returns {string}
 */
export function pickRelatedWorkTitle(item, titleField = 'translated_title') {
  if (!item || typeof item !== 'object') return ''
  const avid = String(item.avid || '').trim()
  const order =
    titleField === 'original_title'
      ? ['original_title', 'source_title', 'translated_title']
      : titleField === 'source_title'
        ? ['source_title', 'translated_title', 'original_title']
        : ['translated_title', 'source_title', 'original_title']
  for (const key of order) {
    const value = String(item[key] || '').trim()
    if (value) return value
  }
  return avid
}

/**
 * @param {Record<string, unknown>} item
 * @returns {Record<string, unknown>}
 */
export function relatedWorkToQueuePayload(item) {
  return {
    avid: item.avid,
    title: pickRelatedWorkTitle(item),
    has_video: item.has_video,
    file_exists: item.has_video,
  }
}

/**
 * @param {Array<{ items?: unknown[] }>} sections
 * @returns {Array<{ items: unknown[] }>}
 */
export function filterNonEmptyRelatedSections(sections) {
  if (!Array.isArray(sections)) return []
  return sections.filter((section) => Array.isArray(section?.items) && section.items.length > 0)
}
