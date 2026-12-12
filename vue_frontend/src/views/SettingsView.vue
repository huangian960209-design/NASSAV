<script setup>
import { computed, ref, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { sourceApi } from '../api'
import { useToastStore } from '../stores/toast'
import { useSettingsStore } from '../stores/settings'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { AVAILABLE_FONTS } from '../config/fonts'
import SettingsSidebarMenu from '../components/settings/SettingsSidebarMenu.vue'
import SettingsModal from '../components/settings/SettingsModal.vue'
import CookieManagementPanel from '../components/settings/CookieManagementPanel.vue'
import GeneralSettingsPanel from '../components/settings/GeneralSettingsPanel.vue'
import FocusTrainingPanel from '../components/settings/FocusTrainingPanel.vue'
import BookmarkletPanel from '../components/settings/BookmarkletPanel.vue'
import ExtensionDownloadPanel from '../components/settings/ExtensionDownloadPanel.vue'
import StorageDataPanel from '../components/settings/StorageDataPanel.vue'
import DesktopWindowSettingsPanel from '../components/settings/DesktopWindowSettingsPanel.vue'
import RemoteSettingsPanel from '../components/settings/RemoteSettingsPanel.vue'

const route = useRoute()
const router = useRouter()
const toastStore = useToastStore()
const settingsStore = useSettingsStore()

// 設定選單項目（對應完整新版 7 大設定分頁）
const menuItems = [
  { id: 'general', name: '通用設定' },
  { id: 'focus-training', name: '時間訓練' },
  { id: 'bookmarklet', name: '書籤小工具' },
  { id: 'extension', name: '擴充功能' },
  { id: 'cookies', name: 'Cookie 管理' },
  { id: 'storage', name: '儲存資料' },
  { id: 'remote-access', name: '遠端存取' },
]

const validMenuIds = new Set(menuItems.map((item) => item.id))
const initialPanel = String(route.query.panel || route.query.tab || 'general')
const activeMenu = ref(validMenuIds.has(initialPanel) ? initialPanel : 'general')

watch(
  () => route.query.panel || route.query.tab,
  (panel) => {
    const id = String(panel || '')
    if (id && validMenuIds.has(id)) activeMenu.value = id
  }
)

// 字体预览（临时变量，用于预览效果）
const previewFont = ref('Mplus2')
const displayTitleOptions = [
  { value: 'translated_title', label: '翻譯標題' },
  { value: 'source_title', label: '源站標題' },
  { value: 'original_title', label: '原始標題' },
]
const searchResultDisplayOptions = [
  { value: 'grid', label: '標準網格' },
  { value: 'masonry', label: '兩列瀑布流' },
]

// 下载源列表数据
const sources = ref([])
const loading = ref(true)

// 弹窗状态
const showViewModal = ref(false)
const showEditModal = ref(false)
const showDeleteConfirm = ref(false)
const currentSource = ref(null)
const editCookieValue = ref('')
const viewCookieValue = ref('')

// 選擇選單項目並同步 URL query
const selectMenu = (menuId) => {
  activeMenu.value = menuId
  router.replace({ query: { ...route.query, panel: menuId } })
}

// 格式化时间
const formatTime = (isoString) => {
  if (!isoString) return null
  try {
    const date = new Date(isoString)
    return date
      .toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      })
      .replace(/\//g, '-')
  } catch (_e) {
    return isoString
  }
}

// 加载数据
const loadData = async () => {
  loading.value = true
  try {
    // 1. 获取所有可用源列表
    const sourcesResponse = await sourceApi.getList()
    const availableSources = sourcesResponse.data || []

    // 2. 获取已设置的 Cookie 列表
    const cookiesResponse = await sourceApi.getCookies()
    const cookieData = cookiesResponse.data || []

    // 3. 构建 Cookie 映射表（source -> cookie info）
    // 使用小写作为 key 以支持大小写不敏感匹配
    const cookieMap = {}
    cookieData.forEach((item) => {
      cookieMap[item.source.toLowerCase()] = {
        cookie: item.cookie,
        mtime: item.mtime,
      }
    })

    // 4. 合并数据
    sources.value = availableSources.map((sourceName) => {
      const cookieInfo = cookieMap[sourceName.toLowerCase()]
      return {
        name: sourceName,
        hasCookie: !!cookieInfo,
        lastUpdate: cookieInfo ? formatTime(cookieInfo.mtime) : null,
        cookie: cookieInfo ? cookieInfo.cookie : null,
      }
    })
  } catch (err) {
    console.error('加载 Cookie 数据失败:', err)
    toastStore.error(err.message || '加载数据失败')
  } finally {
    loading.value = false
  }
}

// 查看 Cookie
const viewCookie = (source) => {
  currentSource.value = source
  viewCookieValue.value = source.cookie || ''
  showViewModal.value = true
}

// 打开编辑弹窗
const openEditModal = (source) => {
  currentSource.value = source
  editCookieValue.value = source.cookie || ''
  showEditModal.value = true
}

// 保存 Cookie
const saveCookie = async () => {
  if (!currentSource.value) return
  try {
    await sourceApi.setCookie({
      source: currentSource.value.name,
      cookie: editCookieValue.value,
    })
    toastStore.success('Cookie 设置成功')
    showEditModal.value = false
    loadData()
  } catch (err) {
    toastStore.error(err.message || '设置失败')
  }
}

// 自动获取 Cookie
const autoFetchCookie = async (source) => {
  const targetSource = source || currentSource.value
  if (!targetSource) return

  try {
    await sourceApi.setCookie({
      source: targetSource.name,
      auto: true,
    })
    toastStore.success('已触发自动获取 Cookie')
    showEditModal.value = false
    loadData()
  } catch (err) {
    toastStore.error(err.message || '自动获取失败')
  }
}

// 确认删除
const confirmDelete = (source) => {
  currentSource.value = source
  showDeleteConfirm.value = true
}

// 执行删除
const handleDelete = async () => {
  if (!currentSource.value) return
  try {
    await sourceApi.deleteCookie(currentSource.value.name)
    toastStore.success('Cookie 已清除')
    loadData()
  } catch (err) {
    toastStore.error(err.message || '清除失败')
  }
}

// 保存设置
const handleSaveSettings = async () => {
  try {
    // 应用预览字体到全局设置
    settingsStore.fontFamily = previewFont.value
    await settingsStore.saveSettings()
    toastStore.success('设置已保存')
  } catch (err) {
    toastStore.error(err.message || '保存设置失败')
  }
}

// 组件挂载时加载数据
onMounted(async () => {
  loadData()
  await settingsStore.loadSettings()
  // 初始化预览字体为当前设置
  previewFont.value = settingsStore.fontFamily
})

const cookieTextareaStyle = computed(() => {
  if (settingsStore.colorMode === 'light') {
    return {
      background: 'rgba(255, 255, 255, 0.96)',
      border: '1px solid rgba(15, 23, 42, 0.12)',
      color: '#1f2937',
    }
  }
  return {
    background: 'rgba(0, 0, 0, 0.4)',
    border: '1px solid var(--border-color)',
    color: 'var(--text-primary)',
  }
})

const copyCookie = async () => {
  const text = viewCookieValue.value || ''
  if (!text) {
    toastStore.warning('暂无可复制内容')
    return
  }
  try {
    await navigator.clipboard.writeText(text)
    toastStore.success('Cookie 已复制到剪贴板')
  } catch (_error) {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.focus()
      textarea.select()
      const copied = document.execCommand('copy')
      document.body.removeChild(textarea)
      if (copied) toastStore.success('Cookie 已复制到剪贴板')
      else toastStore.error('复制失败，请手动复制')
    } catch (__error) {
      toastStore.error('复制失败，请手动复制')
    }
  }
}
</script>

<template>
  <div class="settings-page">
    <!-- Header -->
    <div class="mb-8">
      <h1 class="text-[2rem] font-bold text-[var(--text-primary)] mb-2">系统设置</h1>
      <p class="text-[var(--text-muted)] text-base">配置系统参数和管理 Cookie</p>
    </div>

    <!-- Main Content: Left Menu + Right Panel -->
    <div class="flex gap-6">
      <!-- Left Sidebar Menu -->
      <div class="w-64 flex-shrink-0">
        <SettingsSidebarMenu :items="menuItems" :active-id="activeMenu" @select="selectMenu" />
      </div>

      <!-- Right Content Panel -->
      <div class="flex-1 min-w-0">
        <transition name="settings-panel-fade" mode="out-in">
          <div :key="activeMenu" class="tw-surface-overlay rounded-xl p-6">
            <RemoteSettingsPanel v-if="activeMenu === 'remote-access'" />
            <FocusTrainingPanel v-else-if="activeMenu === 'focus-training'" />
            <BookmarkletPanel v-else-if="activeMenu === 'bookmarklet'" />
            <ExtensionDownloadPanel v-else-if="activeMenu === 'extension'" />
            <StorageDataPanel v-else-if="activeMenu === 'storage'" />
            <CookieManagementPanel
              v-else-if="activeMenu === 'cookies'"
              :loading="loading"
              :sources="sources"
              @view="viewCookie"
              @edit="openEditModal"
              @delete="confirmDelete"
            />
            <div v-else-if="activeMenu === 'general'" class="space-y-6">
              <GeneralSettingsPanel
                :settings="settingsStore"
                :preview-font="previewFont"
                :display-title-options="displayTitleOptions"
                :search-result-display-options="searchResultDisplayOptions"
                :available-fonts="AVAILABLE_FONTS"
                @update:preview-font="previewFont = $event"
                @save="handleSaveSettings"
              />
              <DesktopWindowSettingsPanel />
            </div>
          </div>
        </transition>
      </div>
    </div>

    <!-- 查看 Cookie 弹窗 -->
    <SettingsModal
      :show="showViewModal"
      :title="`查看 Cookie - ${currentSource?.name || ''}`"
      @close="showViewModal = false"
    >
      <div
        class="bg-[var(--bg-black-40)] rounded-xl p-4 font-mono text-sm text-white break-all max-h-[400px] overflow-y-auto border border-[var(--border-white-5)]"
      >
        {{ viewCookieValue || '无内容' }}
      </div>

      <template #footer>
        <div class="flex items-center justify-between">
          <button class="settings-modal-action-btn" @click="copyCookie">复制</button>
          <button class="settings-modal-action-btn" @click="showViewModal = false">关闭</button>
        </div>
      </template>
    </SettingsModal>

    <!-- 编辑 Cookie 弹窗 -->
    <SettingsModal
      :show="showEditModal"
      :title="`设置 Cookie - ${currentSource?.name || ''}`"
      @close="showEditModal = false"
    >
      <p class="text-sm text-[var(--text-muted)] mb-4">
        请输入从浏览器获取的 Cookie 字符串。通常包含 PHPSESSID 等字段。
      </p>
      <textarea
        v-model="editCookieValue"
        class="w-full h-48 rounded-xl p-4 font-mono text-sm focus:outline-none transition-all resize-none"
        :style="cookieTextareaStyle"
        placeholder="粘贴 Cookie 字符串到这里..."
      />

      <template #footer>
        <div class="flex justify-between items-center">
          <button
            class="px-4 py-2 rounded-xl bg-[var(--bg-white-5)] text-[var(--text-muted)] text-sm border border-white/[0.08] hover:bg-[var(--bg-white-10)] hover:text-[var(--text-primary)] transition-all"
            @click="autoFetchCookie()"
          >
            ✨ 自动获取
          </button>
          <button class="settings-modal-primary-btn" @click="saveCookie">保存</button>
        </div>
      </template>
    </SettingsModal>

    <!-- 删除确认 -->
    <ConfirmDialog
      v-model:show="showDeleteConfirm"
      title="清除 Cookie"
      :message="`确定要清除 ${currentSource?.name} 的 Cookie 吗？清除后可能无法正常访问该源。`"
      confirm-text="确定清除"
      type="danger"
      @confirm="handleDelete"
    />
  </div>
</template>

<style scoped>
.settings-page {
  animation: fadeIn 0.5s ease;
}

.settings-panel-fade-enter-active,
.settings-panel-fade-leave-active {
  transition:
    opacity 0.26s ease,
    transform 0.26s ease,
    filter 0.26s ease;
}

.settings-panel-fade-enter-from,
.settings-panel-fade-leave-to {
  opacity: 0;
  transform: translateX(14px);
  filter: blur(4px);
}

.settings-modal-action-btn {
  display: inline-flex;
  min-height: 2.7rem;
  min-width: 5.5rem;
  align-items: center;
  justify-content: center;
  border-radius: 0.9rem;
  border: 1px solid rgba(255, 107, 107, 0.32);
  background: rgba(255, 107, 107, 0.1);
  color: var(--accent-primary);
  font-size: 0.95rem;
  font-weight: 700;
  transition:
    transform 0.2s ease,
    border-color 0.2s ease,
    background 0.2s ease,
    box-shadow 0.2s ease;
}

.settings-modal-action-btn:hover {
  transform: translateY(-1px);
  border-color: rgba(255, 107, 107, 0.5);
  background: rgba(255, 107, 107, 0.16);
  box-shadow: 0 10px 24px rgba(255, 107, 107, 0.16);
}

.settings-modal-primary-btn {
  display: inline-flex;
  min-height: 2.2rem;
  min-width: 6.6rem;
  align-items: center;
  justify-content: center;
  border-radius: 0.9rem;
  border: 1px solid rgba(255, 107, 107, 0.56);
  background: linear-gradient(135deg, var(--accent-primary), var(--accent-secondary));
  color: #fff;
  font-size: 0.95rem;
  font-weight: 700;
  box-shadow: 0 12px 26px rgba(255, 107, 107, 0.24);
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease,
    filter 0.2s ease;
}

.settings-modal-primary-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 14px 28px rgba(255, 107, 107, 0.3);
  filter: saturate(1.05);
}

@keyframes fadeIn {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* 响应式布局 */
@media (max-width: 768px) {
  .flex {
    flex-direction: column;
  }

  .w-64 {
    width: 100%;
  }
}
</style>
