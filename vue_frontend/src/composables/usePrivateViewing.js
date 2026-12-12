import { onBeforeUnmount, ref } from 'vue'
import { isPrivateViewing, setPrivateViewing } from '../lib/insights-collector.js'

export function usePrivateViewing() {
  const privateViewing = ref(isPrivateViewing())
  const synchronize = () => {
    privateViewing.value = isPrivateViewing()
  }
  window.addEventListener('nassav:insights-privacy', synchronize)
  onBeforeUnmount(() => window.removeEventListener('nassav:insights-privacy', synchronize))
  return { privateViewing, togglePrivate: () => setPrivateViewing(privateViewing.value) }
}
