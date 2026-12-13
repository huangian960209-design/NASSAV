import { renderSettingsPathRow, renderSettingsSection } from './settings-ui.js'

export function createStorageLocations({ h, ref, onMounted, api, useToast }) {
  return {
    name: 'StorageLocations',
    setup() {
      const rows = ref([])
      const error = ref('')
      const saving = ref('')
      const editingKey = ref('')
      const toast = useToast()

      async function load() {
        try {
          const response = await api.getPaths()
          rows.value = (response.data?.directories || []).map((row) => ({
            ...row,
            value: row.pending_path || row.path,
          }))
        } catch (e) {
          error.value = e.message || '無法讀取儲存位置'
        }
      }

      async function save(row) {
        if (saving.value) return
        saving.value = row.key
        try {
          await api.updatePaths({ directories: { [row.key]: row.value } })
          toast.success('目錄已儲存；請搬移既有資料後完整重啟程式及 worker')
          editingKey.value = ''
          await load()
        } catch (e) {
          toast.error(e.message || '無法儲存目錄')
        } finally {
          saving.value = ''
        }
      }

      async function copyPath(pathText) {
        if (!pathText) return
        try {
          await navigator.clipboard.writeText(pathText)
          toast.success('已複製路徑')
        } catch {
          toast.error('無法複製路徑')
        }
      }

      onMounted(load)

      return () =>
        renderSettingsSection(
          h,
          {
            title: '其他資源位置',
            description:
              '變更目錄不會自動搬移既有檔案。請先備份並搬移資料，再完整重啟程式與 worker。',
            className: 'storage-locations-panel',
          },
          [
            error.value ? h('p', { role: 'alert', class: 'nyxia-storage-error' }, error.value) : null,
            ...rows.value.map((row) =>
              renderSettingsPathRow(h, {
                key: row.key,
                id: `storage-${row.key}`,
                label: row.label,
                path: row.path,
                pendingPath: row.pending_path,
                placeholder: '絕對目錄路徑',
                editing: editingKey.value === row.key,
                saving: saving.value === row.key,
                draft: row.value,
                onToggleEdit: () => {
                  editingKey.value = editingKey.value === row.key ? '' : row.key
                },
                onInput: (val) => {
                  row.value = val
                },
                onSave: () => {
                  void save(row)
                },
                onCopy: copyPath,
              })
            ),
          ]
        )
    },
  }
}
