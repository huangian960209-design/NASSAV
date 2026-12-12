/** Geometry for the playback-wall filter wheel. Angles start at 12 o'clock and run clockwise. */

export const WHEEL_VIEW = 340
export const WHEEL_CENTER = 170
export const PETAL_INNER = 72
export const PETAL_OUTER = 148
export const PETAL_GAP = 3
export const PETAL_CORNER = 13
export const PETAL_LIFT = 12
export const FAN_COUNT = 4
export const FAN_INNER = PETAL_OUTER
export const FAN_OUTER = 214
export const FAN_SPREAD = 180
export const FAN_GAP = 3.5
export const FAN_BLEED = 90
export const FAN_VIEW = WHEEL_VIEW + FAN_BLEED * 2

/** Download, then region, then the four library slots beside them. */
export const WHEEL_SLOTS = [
  { id: 'download', kind: 'download', center: 330, title: '下載狀態' },
  { id: 'region', kind: 'region', center: 30, title: '所有地區' },
  { id: 'actor', kind: 'actor', center: 90, title: '演員' },
  { id: 'genre', kind: 'genre', center: 150, title: '類別' },
  { id: 'publisher', kind: 'publisher', center: 210, title: '發行商' },
  { id: 'series', kind: 'series', center: 270, title: '系列' },
]

/** Actor page: download and genre stay, and cast size sits on the bottom petal. */
export const ACTOR_WHEEL_SLOTS = [
  { id: 'download', kind: 'download', center: 300, title: '下載狀態' },
  { id: 'genre', kind: 'genre', center: 60, title: '類別' },
  { id: 'cast', kind: 'cast', center: 180, title: '人數' },
]

export function petalSpan(slotCount = WHEEL_SLOTS.length) {
  const count = Math.max(1, slotCount)
  return 360 / count - PETAL_GAP
}

export function polarPoint(cx, cy, radius, deg) {
  const angle = ((deg - 90) * Math.PI) / 180
  return {
    x: cx + radius * Math.cos(angle),
    y: cy + radius * Math.sin(angle),
  }
}

export function annularSectorPath(cx, cy, innerR, outerR, startDeg, endDeg) {
  const fmt = (point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`
  const large = Math.abs(endDeg - startDeg) > 180 ? 1 : 0
  const outerStart = polarPoint(cx, cy, outerR, startDeg)
  const outerEnd = polarPoint(cx, cy, outerR, endDeg)
  const innerEnd = polarPoint(cx, cy, innerR, endDeg)
  const innerStart = polarPoint(cx, cy, innerR, startDeg)
  return [
    `M ${fmt(outerStart)}`,
    `A ${outerR} ${outerR} 0 ${large} 1 ${fmt(outerEnd)}`,
    `L ${fmt(innerEnd)}`,
    `A ${innerR} ${innerR} 0 ${large} 0 ${fmt(innerStart)}`,
    'Z',
  ].join(' ')
}

function roundedAnnularSector(cx, cy, innerR, outerR, startDeg, endDeg, corner) {
  const span = Math.abs(endDeg - startDeg)
  const c = Math.min(corner, (outerR - innerR) / 3, innerR * 0.45)
  const dOuter = (Math.asin(Math.min(0.92, c / (outerR - c))) * 180) / Math.PI
  const dInner = (Math.asin(Math.min(0.92, c / (innerR + c))) * 180) / Math.PI
  if (dOuter * 2 >= span || dInner * 2 >= span) {
    return annularSectorPath(cx, cy, innerR, outerR, startDeg, endDeg)
  }

  const pt = (radius, deg) => polarPoint(cx, cy, radius, deg)
  const fmt = (point) => `${point.x.toFixed(2)} ${point.y.toFixed(2)}`
  const outerA0 = startDeg + dOuter
  const outerA1 = endDeg - dOuter
  const innerA0 = startDeg + dInner
  const innerA1 = endDeg - dInner
  const rayOuter = (outerR - c) * Math.cos((dOuter * Math.PI) / 180)
  const rayInner = (innerR + c) * Math.cos((dInner * Math.PI) / 180)
  const large = outerA1 - outerA0 > 180 ? 1 : 0

  return [
    `M ${fmt(pt(outerR, outerA0))}`,
    `A ${outerR} ${outerR} 0 ${large} 1 ${fmt(pt(outerR, outerA1))}`,
    `A ${c} ${c} 0 0 1 ${fmt(pt(rayOuter, endDeg))}`,
    `L ${fmt(pt(rayInner, endDeg))}`,
    `A ${c} ${c} 0 0 1 ${fmt(pt(innerR, innerA1))}`,
    `A ${innerR} ${innerR} 0 ${large} 0 ${fmt(pt(innerR, innerA0))}`,
    `A ${c} ${c} 0 0 1 ${fmt(pt(rayInner, startDeg))}`,
    `L ${fmt(pt(rayOuter, startDeg))}`,
    `A ${c} ${c} 0 0 1 ${fmt(pt(outerR, outerA0))}`,
    'Z',
  ].join(' ')
}

export function petalPath(centerDeg, slotCount = WHEEL_SLOTS.length) {
  const span = petalSpan(slotCount)
  return roundedAnnularSector(
    WHEEL_CENTER,
    WHEEL_CENTER,
    PETAL_INNER,
    PETAL_OUTER,
    centerDeg - span / 2,
    centerDeg + span / 2,
    PETAL_CORNER
  )
}

export function petalAnchor(centerDeg, radius = (PETAL_INNER + PETAL_OUTER) / 2) {
  const point = polarPoint(WHEEL_CENTER, WHEEL_CENTER, radius, centerDeg)
  return {
    left: `${(point.x / WHEEL_VIEW) * 100}%`,
    top: `${(point.y / WHEEL_VIEW) * 100}%`,
  }
}

function fanLayout(parentCenter, count = FAN_COUNT, spreadLimit) {
  const size = Math.max(1, Math.min(FAN_COUNT, count))
  const natural = size === 1 ? 28 : (FAN_SPREAD * size) / FAN_COUNT
  const spread = spreadLimit == null ? natural : spreadLimit
  const span = (spread - FAN_GAP * (size - 1)) / size
  const start = parentCenter - spread / 2
  return { size, span, start, spread }
}

export function fanPetals(parentCenter, count = FAN_COUNT, spreadLimit) {
  const { size, span, start } = fanLayout(parentCenter, count, spreadLimit)
  return Array.from({ length: size }, (_, index) => {
    const center = start + span / 2 + index * (span + FAN_GAP)
    return {
      center,
      d: roundedAnnularSector(
        WHEEL_CENTER,
        WHEEL_CENTER,
        FAN_INNER,
        FAN_OUTER,
        center - span / 2,
        center + span / 2,
        10
      ),
      anchor: petalAnchor(center, (FAN_INNER + FAN_OUTER) / 2),
    }
  })
}

/** Invisible hit area from the parent petal out past the fan, including the gaps. */
export function fanReachPath(parentCenter, count = FAN_COUNT, spreadLimit) {
  const { start, spread } = fanLayout(parentCenter, count, spreadLimit)
  return annularSectorPath(
    WHEEL_CENTER,
    WHEEL_CENTER,
    PETAL_OUTER - 8,
    FAN_OUTER + 18,
    start - 10,
    start + spread + 10
  )
}

export function petalLift(centerDeg, distance = PETAL_LIFT) {
  const offset = polarPoint(0, 0, distance, centerDeg)
  return {
    x: offset.x,
    y: offset.y,
  }
}
