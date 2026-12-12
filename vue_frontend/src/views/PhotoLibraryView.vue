<script>
import { h, ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ResourceSearchBar from '../components/ResourceSearchBar.vue'
import CustomSelect from '../components/CustomSelect.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { createPhotoLibrary } from '../../photo-library/index.js'

export default createPhotoLibrary({
  h,
  ref,
  computed,
  watch,
  onMounted,
  onBeforeUnmount,
  nextTick,
  useRoute,
  useRouter,
  SearchBar: ResourceSearchBar,
  CustomSelect,
  ConfirmDialog,
})
</script>
