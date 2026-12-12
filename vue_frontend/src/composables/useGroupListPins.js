import { ref } from 'vue'

import {
  loadGroupListPins,
  saveGroupListPins,
  sortGroupsByPins,
  toggleGroupListPin,
} from '../lib/group-list-pins.js'

/**
 * @param {'genres' | 'actors' | 'publishers' | 'series' | 'collections'} scope
 */
export function useGroupListPins(scope) {
  const pinnedIds = ref(loadGroupListPins(scope))

  function persist(next) {
    pinnedIds.value = next
    saveGroupListPins(scope, next)
  }

  function togglePin(id) {
    persist(toggleGroupListPin(id, pinnedIds.value))
  }

  function isPinned(id) {
    return pinnedIds.value.includes(Number(id))
  }

  function sortGroups(groups) {
    return sortGroupsByPins(groups, pinnedIds.value)
  }

  return {
    pinnedIds,
    togglePin,
    isPinned,
    sortGroups,
  }
}
