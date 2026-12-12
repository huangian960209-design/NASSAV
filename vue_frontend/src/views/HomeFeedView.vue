<script>
import {
  h,
  ref,
  reactive,
  computed,
  onMounted,
  onBeforeUnmount,
  nextTick,
} from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { resourceApi, actorApi, xVideoApi } from '../api/index.js'
import { useResourceStore } from '../stores/resource.js'
import { usePlaybackQueueStore } from '../stores/playbackQueue.js'
import { useWebSocketStore } from '../stores/websocket.js'
import { useToastStore } from '../stores/toast.js'
import { useSettingsStore } from '../stores/settings.js'
import { usePlaybackProgress } from '../composables/usePlaybackProgress.js'
import { pickRelatedWorkTitle } from '../lib/related-recommendations.js'
import ResourceCard from '../components/ResourceCard.vue'
import DownloadQueueMini from '../components/home/DownloadQueueMini.vue'
import AddToCollectionMenu from '../components/AddToCollectionMenu.vue'
import StarRatingInput from '../components/StarRatingInput.vue'
import { createHomeFeed } from '../../home-feed/index.js'

function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0))
  if (!total) return ''
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const remain = total % 60
  if (hours) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remain).padStart(2, '0')}`
  }
  return `${minutes}:${String(remain).padStart(2, '0')}`
}

function displayTitle(resource, field = 'source_title') {
  return pickRelatedWorkTitle(resource, field)
}

export default createHomeFeed({
  h,
  ref,
  reactive,
  computed,
  onMounted,
  onBeforeUnmount,
  nextTick,
  RouterLink,
  useRoute,
  resourceApi,
  actorApi,
  xVideoApi,
  useResourceStore,
  useQueue: usePlaybackQueueStore,
  useTasks: useWebSocketStore,
  usePlaybackProgress,
  useToast: useToastStore,
  useSettings: useSettingsStore,
  displayTitle,
  formatDuration,
  ResourceCard,
  DownloadQueueMini,
  CollectionMenu: AddToCollectionMenu,
  RatingInput: StarRatingInput,
})
</script>
