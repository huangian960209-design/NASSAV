export function createStorageLocations({ h, ref, onMounted, api, useToast }) {
 return { name: 'StorageLocations', setup() {
  const rows = ref([]), error = ref(''), saving = ref('')
  const toast = useToast()
  async function load() {
   try {
    const response = await api.getPaths()
    rows.value = (response.data?.directories || []).map(row => ({ ...row, value: row.pending_path || row.path }))
   } catch (e) { error.value = e.message || '無法讀取儲存位置' }
  }
  async function save(row) {
   if(saving.value) return
   saving.value = row.key
   try {
    await api.updatePaths({ directories: { [row.key]: row.value } })
    toast.success('目錄已儲存；請搬移既有資料後完整重啟程式及 worker')
    await load()
   } catch(e) { toast.error(e.message || '無法儲存目錄') }
   finally { saving.value = '' }
  }
  onMounted(load)
  return () => h('section', { class: 'storage-locations-panel' }, [
   h('h2', {}, '其他資料儲存位置'),
   h('p', {}, '變更目錄不會搬移既有檔案。請先備份並搬移資料，再完整重啟程式與 worker。字幕未指定時仍使用影片旁的字幕檔；照片來源未指定時沿用影片目錄。'),
   error.value ? h('p', { role:'alert' }, error.value) : null,
   ...rows.value.map(row => h('form', { key:row.key, class:'storage-location-row', onSubmit:event=>{event.preventDefault();void save(row)} }, [
    h('label', { for:`storage-${row.key}` }, row.label),
    h('div', {}, [h('input', { id:`storage-${row.key}`, value:row.value, placeholder:'絕對目錄路徑', onInput:event=>{row.value=event.target.value} }),
      h('button', { type:'submit', disabled:!!saving.value || !row.value.trim() }, saving.value===row.key?'儲存中…':'儲存目錄')]),
    h('p', {}, row.pending_path && row.pending_path!==row.path ? `待重啟：${row.pending_path}（目前：${row.path || '預設位置'}）` : `目前：${row.path || '沿用預設位置'}`),
   ])),
  ])
 } }
}
