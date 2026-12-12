import { ref } from 'vue'

export const pageMotion = ref('page')

export function playLibraryDrop() {
  pageMotion.value = 'library-drop'
}

export function resetPageMotion() {
  pageMotion.value = 'page'
}
