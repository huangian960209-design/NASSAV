import { ref } from 'vue'
import { resourceApi } from '../api/index.js'

export function useRegionOptions() {
  const regions = ref([])

  async function loadRegions(params = {}) {
    try {
      const response = await resourceApi.listRegions(params)
      const list = response?.data?.regions
      regions.value = Array.isArray(list) ? list : []
    } catch {
      regions.value = []
    }
  }

  return { regions, loadRegions }
}
