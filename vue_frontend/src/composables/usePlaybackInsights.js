import { onBeforeUnmount, toValue, watch } from 'vue'
import { trackInsightsVideo } from '../lib/insights-collector.js'

export function usePlaybackInsights(target, videoRef) {
  let stop = null
  watch(
    () => [toValue(target), videoRef.value],
    ([key, video]) => {
      stop?.()
      stop = null
      if (key && video) stop = trackInsightsVideo(video, key)
    },
    { immediate: true, flush: 'post' }
  )
  onBeforeUnmount(() => stop?.())
}
