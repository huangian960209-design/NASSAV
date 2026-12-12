import { defineStore } from 'pinia'
import { ref } from 'vue'
import { settingsApi } from '../api/index.js'

const LOCAL_PREFS_KEY = 'nassav_ui_extra_settings_v1'

function readLocalPrefs() {
  if (typeof localStorage === 'undefined') return {}
  try {
    return JSON.parse(localStorage.getItem(LOCAL_PREFS_KEY) || '{}') || {}
  } catch {
    return {}
  }
}

function writeLocalPrefs(prefs) {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    /* ignore storage quota errors */
  }
}

export const useSettingsStore = defineStore('settings', () => {
  const local = readLocalPrefs()

  // 是否顯示女優頭像
  const showActorAvatar = ref(true)

  // 顯示哪個標題欄位：original_title | source_title | translated_title
  const displayTitle = ref('source_title')

  // 字型樣式：Mplus2 | TheWriteRight | ZenKakuGothicNew
  const fontFamily = ref('Mplus2')

  // 主題模式：light | dark
  const colorMode = ref('dark')

  // 推薦搜尋結果展示樣式：grid | masonry
  const searchResultDisplayStyle = ref('grid')

  // 演員名字顯示語言：ja | zh | en
  const actorNameLanguage = ref(local.actorNameLanguage || 'ja')

  // 隨機播放精華片段秒數：'300' | '180' | '600' | 'full'
  const reelHighlightSeconds = ref(local.reelHighlightSeconds || '300')

  // 短片流時間顯示：elapsed | remaining
  const reelTimeDisplay = ref(local.reelTimeDisplay || 'remaining')

  // 短片流來源：all | av | x
  const reelFeedSource = ref(local.reelFeedSource || 'all')

  // 短片流自動播放下一段
  const reelAutoAdvance = ref(
    local.reelAutoAdvance !== undefined ? Boolean(local.reelAutoAdvance) : true
  )

  const loaded = ref(false)
  let loadPromise = null

  async function loadSettings(force = false) {
    if (loaded.value && !force) {
      return { success: true, cached: true }
    }
    if (loadPromise && !force) {
      return loadPromise
    }

    loadPromise = (async () => {
      try {
        const response = await settingsApi.get()
        const data = response.data || {}

        if (data.enable_avatar !== undefined) {
          showActorAvatar.value = data.enable_avatar === 'true'
        }
        if (data.display_title !== undefined) {
          displayTitle.value = data.display_title
        }
        if (data.font_family !== undefined) {
          fontFamily.value = data.font_family
        }
        if (data.color_mode !== undefined) {
          colorMode.value = data.color_mode
        }
        if (data.search_result_display_style !== undefined) {
          searchResultDisplayStyle.value = data.search_result_display_style
        }
        if (data.actor_name_language !== undefined) {
          actorNameLanguage.value = data.actor_name_language
        }
        if (data.reel_highlight_seconds !== undefined) {
          reelHighlightSeconds.value = String(data.reel_highlight_seconds)
        }
        if (data.reel_time_display !== undefined) {
          reelTimeDisplay.value = data.reel_time_display
        }
        if (data.reel_feed_source !== undefined) {
          reelFeedSource.value = data.reel_feed_source
        }
        if (data.reel_auto_advance !== undefined) {
          reelAutoAdvance.value = data.reel_auto_advance === 'true' || data.reel_auto_advance === true
        }
        loaded.value = true
        return { success: true }
      } catch (err) {
        console.error('載入使用者設定失敗:', err)
        throw err
      } finally {
        loadPromise = null
      }
    })()

    try {
      return await loadPromise
    } catch (err) {
      return { success: false, error: err }
    }
  }

  async function saveSettings() {
    writeLocalPrefs({
      actorNameLanguage: actorNameLanguage.value,
      reelHighlightSeconds: reelHighlightSeconds.value,
      reelTimeDisplay: reelTimeDisplay.value,
      reelFeedSource: reelFeedSource.value,
      reelAutoAdvance: reelAutoAdvance.value,
    })
    try {
      await settingsApi.update({
        enable_avatar: showActorAvatar.value ? 'true' : 'false',
        display_title: displayTitle.value,
        font_family: fontFamily.value,
        color_mode: colorMode.value,
        search_result_display_style: searchResultDisplayStyle.value,
      })
      return { success: true }
    } catch (err) {
      console.error('儲存使用者設定失敗:', err)
      throw err
    }
  }

  return {
    showActorAvatar,
    displayTitle,
    fontFamily,
    colorMode,
    searchResultDisplayStyle,
    actorNameLanguage,
    reelHighlightSeconds,
    reelTimeDisplay,
    reelFeedSource,
    reelAutoAdvance,
    loaded,
    loadSettings,
    saveSettings,
  }
})
