/**
 * 行動／觸控裝置不啟用卡片 hover 預覽，避免耗流量與無 hover 體驗。
 */
export function isMobilePreviewDisabled() {
  if (typeof window === 'undefined') return true
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const narrow = window.matchMedia('(max-width: 767px)').matches
  return coarse || narrow
}
