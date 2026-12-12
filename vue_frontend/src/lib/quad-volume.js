/** Quad-theater mixer: master gain multiplies each channel. Percents are 0–100. */

export function clampVolumePercent(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return 0
  return Math.min(100, Math.max(0, Math.round(n)))
}

/** Linear playback gain in 0..1. */
export function quadChannelGain(masterPercent, channelPercent) {
  return (clampVolumePercent(masterPercent) / 100) * (clampVolumePercent(channelPercent) / 100)
}

/**
 * Map a media-element gain back to a channel percent, keeping the master level fixed.
 * Returns 0 when the master is silent.
 */
export function channelPercentFromGain(masterPercent, gain) {
  const master = clampVolumePercent(masterPercent) / 100
  if (master <= 0) return 0
  const raw = Number(gain)
  if (!Number.isFinite(raw)) return 0
  return clampVolumePercent((raw / master) * 100)
}
