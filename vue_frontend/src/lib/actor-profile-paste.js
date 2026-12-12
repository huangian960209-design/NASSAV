const LABELS = {
  生日: 'birthday',
  星座: 'zodiac',
  身長: 'height',
  身高: 'height',
  三圍: 'measurements',
  罩杯: 'cup',
  收錄: 'catalog',
}

export function parseActorProfilePaste(text) {
  const parsed = {}
  const lines = normalizeDigits(String(text || ''))
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  let pending = null
  for (const line of lines) {
    const labeled = line.match(/^([^:：]{1,8})[:：]\s*(.*)$/)
    const label = labeled ? LABELS[labeled[1].trim()] : null
    if (label) {
      const rest = labeled[2].trim()
      if (rest) {
        assignField(parsed, label, rest)
        pending = null
      } else {
        pending = label
      }
      continue
    }
    if (pending) {
      assignField(parsed, pending, line)
      pending = null
      continue
    }
    assignLoose(parsed, line)
  }
  return parsed
}

function assignField(parsed, label, value) {
  if (label === 'birthday') {
    const birthday = parseBirthday(value)
    if (birthday) parsed.birthday = birthday
    return
  }
  if (label === 'height') {
    Object.assign(parsed, parseCompactLine(value))
    if (parsed.height_cm == null) {
      const height = parseHeight(value)
      if (height != null) parsed.height_cm = height
    }
    return
  }
  if (label === 'measurements') {
    Object.assign(parsed, parseCompactLine(value))
    Object.assign(parsed, parseMeasurements(value))
    return
  }
  if (label === 'cup') {
    const cup = parseCup(value)
    if (cup) parsed.cup_size = cup
    return
  }
  if (label === 'catalog') {
    Object.assign(parsed, parseCatalog(value))
  }
}

function assignLoose(parsed, line) {
  if (/^[（(]?\d{1,3}\s*[歲嵗岁][）)]?$/.test(line)) return
  const birthday = parseBirthday(line)
  if (birthday) parsed.birthday = birthday
  Object.assign(parsed, parseCompactLine(line))
  Object.assign(parsed, parseMeasurements(line))
  Object.assign(parsed, parseCatalog(line))
}

function parseBirthday(value) {
  const match = value.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/)
  const numeric = match || value.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (!numeric) return ''
  const year = Number(numeric[1])
  const month = Number(numeric[2])
  const day = Number(numeric[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return ''
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function parseHeight(value) {
  const match = value.match(/(\d{2,3})\s*(?:cm|CM|公分)?/)
  if (!match) return null
  return Number(match[1])
}

function parseCompactLine(value) {
  const result = {}
  const height = value.match(/(\d{2,3})\s*(?:cm|CM|公分)/)
  if (height) result.height_cm = Number(height[1])

  const measure = value.match(
    /(\d{2,3})\s*([A-Za-z]{1,3})\s*[-–—－/／]\s*(\d{2,3})\s*[-–—－/／]\s*(\d{2,3})/
  )
  if (!measure) return result

  const cup = measure[2].toUpperCase()
  const raw = [Number(measure[1]), Number(measure[3]), Number(measure[4])]
  const [bust, waist, hip] = looksLikeInches(raw) ? raw.map(inchesToCm) : raw
  result.bust_cm = bust
  result.waist_cm = waist
  result.hip_cm = hip
  result.cup_size = cup
  return result
}

function looksLikeInches([bust, waist, hip]) {
  return bust <= 45 && waist <= 40 && hip <= 50
}

function inchesToCm(value) {
  return Math.round(value * 2.54)
}

function parseMeasurements(value) {
  const result = {}
  const bust = value.match(
    /胸\s*(\d{2,3})\s*(?:([A-Za-z]{1,4})|[（(]\s*([A-Za-z]{1,4})\s*[）)])?/
  )
  const waist = value.match(/腰\s*(\d{2,3})/)
  const hip = value.match(/臀\s*(\d{2,3})/)
  if (bust) {
    result.bust_cm = Number(bust[1])
    const cup = bust[2] || bust[3]
    if (cup) result.cup_size = cup.toUpperCase()
  }
  if (waist) result.waist_cm = Number(waist[1])
  if (hip) result.hip_cm = Number(hip[1])
  return result
}

export function parseBustText(value) {
  const text = normalizeDigits(String(value ?? ''))
    .trim()
    .toUpperCase()
  if (!text) return { bust: null, cup: '' }
  const letterOnly = text.match(/^([A-Z]{1,4})$/)
  if (letterOnly) return { bust: null, cup: letterOnly[1] }
  const match = text.match(/^(\d{2,3})\s*(?:([A-Z]{1,4})|[（(]\s*([A-Z]{1,4})\s*[）)])?$/)
  if (!match) return { bust: null, cup: '', invalid: true }
  return { bust: Number(match[1]), cup: match[2] || match[3] || '' }
}

function parseCup(value) {
  const match = value.trim().match(/^([A-Za-z]{1,4})$/)
  return match ? match[1].toUpperCase() : ''
}

function parseCatalog(value) {
  const result = {}
  const works = value.match(/(\d+)\s*部/)
  const photos = value.match(/(\d+)\s*張/)
  if (works) result.catalog_work_count = Number(works[1])
  if (photos) result.catalog_photo_count = Number(photos[1])
  return result
}

function normalizeDigits(text) {
  return text.replace(/[０-９]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
}
