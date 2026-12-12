import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useSeriesGroupsStore = defineStore('seriesGroups', () => {
  const groups = ref([])
  const pagination = ref({ total: 0, page: 1, page_size: 15, pages: 1 })
  const loading = ref(false)
  const error = ref(null)

  async function load({
    page = 1,
    page_size = 15,
    order_by = 'count',
    order = 'desc',
    search,
    id,
  } = {}) {
    loading.value = true
    error.value = null
    try {
      const params = { page: String(page), page_size: String(page_size), order_by }
      if (order) params.order = order
      if (typeof search !== 'undefined' && search !== null && String(search).trim() !== '') {
        params.search = String(search).trim()
      }
      if (typeof id !== 'undefined' && id !== null && String(id).trim() !== '') {
        params.id = String(id).trim()
      }
      const qs = new URLSearchParams(params)
      const r = await fetch(`/nassav/api/series?${qs.toString()}`)
      const body = await r.json()
      if (body && body.code === 200) {
        groups.value = body.data || []
        pagination.value = body.pagination || pagination.value
      } else {
        error.value = body && body.message ? body.message : 'Failed to load series'
      }
    } catch (err) {
      error.value = err.message || String(err)
    } finally {
      loading.value = false
    }
  }

  return { groups, pagination, loading, error, load }
})
