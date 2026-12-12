/**
 * Advanced list search syntax (mirrors django_backend/nassav/advanced_search.py).
 */

/**
 * @typedef {{
 *   includeTerms: string[],
 *   excludeTerms: string[],
 *   genres: string[],
 *   actors: string[],
 *   publishers: string[],
 * }} ParsedAdvancedSearch
 */

/**
 * Lightweight tokenizer supporting quotes; keep in sync with backend shlex rules.
 * @param {string} raw
 * @returns {string[]}
 */
export function tokenizeAdvancedSearch(raw) {
  const text = String(raw || '').trim()
  if (!text) return []

  const tokens = []
  let current = ''
  let inQuote = false

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (char === '"') {
      inQuote = !inQuote
      continue
    }
    if (!inQuote && /\s/.test(char)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
      continue
    }
    current += char
  }
  if (current) tokens.push(current)
  return tokens
}

/**
 * @param {string} raw
 * @returns {ParsedAdvancedSearch}
 */
export function parseAdvancedSearch(raw) {
  const parsed = {
    includeTerms: [],
    excludeTerms: [],
    genres: [],
    actors: [],
    publishers: [],
  }

  for (const token of tokenizeAdvancedSearch(raw)) {
    if (!token) continue
    if (token.startsWith('-') && token.length > 1) {
      parsed.excludeTerms.push(token.slice(1))
      continue
    }
    if (token.startsWith('#') && token.length > 1) {
      parsed.genres.push(token.slice(1))
      continue
    }

    const lower = token.toLowerCase()
    if (lower.startsWith('actor:') && token.length > 6) {
      parsed.actors.push(token.slice(6))
      continue
    }
    if (lower.startsWith('publisher:') && token.length > 10) {
      parsed.publishers.push(token.slice(10))
      continue
    }
    if (lower.startsWith('genre:') && token.length > 6) {
      parsed.genres.push(token.slice(6))
      continue
    }

    parsed.includeTerms.push(token)
  }

  return parsed
}

/** @returns {boolean} */
export function hasAdvancedSearchSyntax(raw) {
  const text = String(raw || '').trim()
  if (!text) return false
  if (/\s/.test(text) && text.split(/\s+/).length > 1) return true
  return /[#]|(?:^|\s)-\S|actor:|publisher:|genre:/i.test(text)
}
