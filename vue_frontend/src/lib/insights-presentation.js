export function durationLabel(value) {
  const seconds = Math.max(0, Number(value) || 0)
  if (seconds < 60) return `${Math.round(seconds)} 秒`
  if (seconds < 3600) return `${(seconds / 60).toFixed(seconds < 600 ? 1 : 0)} 分鐘`
  return `${(seconds / 3600).toFixed(1)} 小時`
}

export function calendarWeeks(start, end, timeline = {}) {
  const first = new Date(`${start}T12:00:00`)
  const last = new Date(`${end}T12:00:00`)
  if (!Number.isFinite(+first) || !Number.isFinite(+last) || last < first) return []
  const floor = new Date(last)
  floor.setFullYear(floor.getFullYear() - 1)
  floor.setDate(floor.getDate() + 1)
  if (first < floor) first.setTime(+floor)
  const cursor = new Date(first)
  cursor.setDate(cursor.getDate() - ((cursor.getDay() + 6) % 7))
  const weeks = []
  while (cursor <= last) {
    const week = []
    for (let index = 0; index < 7; index += 1) {
      const date = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}-${String(cursor.getDate()).padStart(2, '0')}`
      week.push({ date, valid: cursor >= first && cursor <= last, seconds: Number(timeline[date]) || 0, month: cursor.getDate() <= 7 ? `${cursor.getMonth() + 1}月` : '' })
      cursor.setDate(cursor.getDate() + 1)
    }
    weeks.push(week)
  }
  return weeks
}

export function recommendationReason(item) {
  if (item.replay_seconds > 0) return '你曾反覆回味的片段'
  if (item.favorite) return '來自你的收藏作品'
  return '符合這段期間的觀看偏好'
}
