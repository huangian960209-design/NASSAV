// 2014–2016 日本女性 1633 人的平均值：下胸圍 73.0 cm、腰圍 69.2 cm，相差約 3.8 cm。
// 出處：日本繊維製品消費科学会誌 Vol.61（2020）。
// 罩杯級距用華歌爾的對照：上胸圍減下胸圍，每 2.5 cm 一階。
const UNDERBUST_OVER_WAIST_CM = 3.8
const CUP_STEPS = [
  [7.5, 'AA'],
  [10, 'A'],
  [12.5, 'B'],
  [15, 'C'],
  [17.5, 'D'],
  [20, 'E'],
  [22.5, 'F'],
  [25, 'G'],
  [27.5, 'H'],
  [30, 'I'],
  [32.5, 'J'],
  [35, 'K'],
]

export function estimateCupFromMeasurements(bust, waist) {
  if (bust == null || waist == null || bust === '' || waist === '') return ''
  const top = Number(bust)
  const middle = Number(waist)
  if (!Number.isFinite(top) || !Number.isFinite(middle)) return ''
  const difference = top - (middle + UNDERBUST_OVER_WAIST_CM)
  if (difference < 6.25) return ''
  let cup = CUP_STEPS[0][1]
  let distance = Infinity
  for (const [center, name] of CUP_STEPS) {
    const gap = Math.abs(difference - center)
    if (gap < distance) {
      cup = name
      distance = gap
    }
  }
  return cup
}
