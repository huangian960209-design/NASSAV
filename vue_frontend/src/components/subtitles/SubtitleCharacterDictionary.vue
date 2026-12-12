<script setup>
import { computed, ref, watch } from 'vue'
import CustomSelect from '../CustomSelect.vue'
import ResourceSearchBar from '../ResourceSearchBar.vue'
import SubtitleDialog from './SubtitleDialog.vue'
import {
  filterPeople,
  mergePeople,
  personLabel,
  personOccurrences,
  removeDictionaryPerson,
  restoreExcludedPerson,
} from '../../lib/subtitle-dictionary.js'
import { formatVideoTime } from '../../lib/video-seek.js'
const props = defineProps({
  book: { type: Object, required: true },
  video: { type: Object, required: true },
  mode: { type: String, default: 'off' },
  busy: Boolean,
  dirty: Boolean,
  error: { type: String, default: '' },
})
const emit = defineEmits(['update:book', 'update:mode', 'save'])
const query = ref('')
const status = ref('all')
const selectedId = ref('')
const editing = ref(false)
const mergeTarget = ref('')
const mergeOpen = ref(false)
const occurrences = ref([])
const deletion = ref(null)
const excludeOnDelete = ref(false)
const deletionError = ref('')
const excludedOpen = ref(false)
const filters = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待確認' },
  { value: 'confirmed', label: '已確認' },
]
const visiblePeople = computed(() => filterPeople(props.book.characters, query.value, status.value))
const person = computed(
  () =>
    visiblePeople.value.find((item) => item.id === selectedId.value) ||
    visiblePeople.value[0] ||
    null
)
const confirmed = computed(() => props.book.characters.filter((item) => item.confirmed).length)
const colorNames = ['柔粉', '天空藍', '薄荷綠', '薰衣草紫', '暖杏', '淺青']
watch(
  () => person.value?.id,
  () => {
    mergeTarget.value = ''
    mergeOpen.value = false
    occurrences.value = person.value ? personOccurrences(props.video, person.value) : []
  }
)
function choose(item) {
  selectedId.value = item.id
  editing.value = true
}
function updatePerson(patch) {
  if (props.busy || !person.value) return
  emit('update:book', {
    ...props.book,
    characters: props.book.characters.map((item) =>
      item.id === person.value.id ? { ...item, ...patch } : item
    ),
  })
}
function confirmPerson() {
  if (props.busy || !person.value) return
  updatePerson({ confirmed: !person.value.confirmed })
}
function requestDelete() {
  if (props.busy || !person.value) return
  deletion.value = JSON.parse(JSON.stringify(person.value))
  excludeOnDelete.value = false
  deletionError.value = ''
}
function deletePerson() {
  if (props.busy || !deletion.value) return
  const current = props.book.characters.find((item) => item.id === deletion.value.id)
  if (!current || JSON.stringify(current) !== JSON.stringify(deletion.value)) {
    deletionError.value = '人物已變更，請取消後重新選取。'
    return
  }
  const index = visiblePeople.value.findIndex((item) => item.id === current.id)
  selectedId.value = visiblePeople.value[index + 1]?.id || visiblePeople.value[index - 1]?.id || ''
  const book = removeDictionaryPerson(props.book, current.id, excludeOnDelete.value)
  emit('update:book', book)
  deletion.value = null
  if (!book.characters.length) editing.value = false
}
function restoreExcluded(id) {
  if (!props.busy) emit('update:book', restoreExcludedPerson(props.book, id))
}
function addPerson() {
  const item = {
    id: crypto.randomUUID(),
    name_ja: '',
    name_zh: '',
    name_en: '',
    aliases: [],
    confirmed: false,
    color: 0,
  }
  query.value = ''
  status.value = 'all'
  selectedId.value = item.id
  editing.value = true
  emit('update:book', { ...props.book, characters: [...props.book.characters, item] })
}
function mergePerson() {
  if (props.busy || !person.value || !mergeTarget.value) return
  const characters = mergePeople(props.book.characters, person.value.id, mergeTarget.value)
  selectedId.value = mergeTarget.value
  emit('update:book', { ...props.book, characters })
  mergeOpen.value = false
}
function seek(record) {
  if (Number.isFinite(record.start)) props.video.currentTime = record.start
}
</script>
<template>
  <div class="subtitle-dictionary" :class="{ 'is-editing': editing }">
    <div class="dictionary-toolbar">
      <p>{{ confirmed }} 位已確認 · {{ book.characters.length - confirmed }} 位待確認</p>
      <label class="subtitle-field"
        ><span>人名色彩標註</span
        ><CustomSelect
          aria-label="人名色彩標註"
          size="sm"
          :model-value="mode"
          :options="[
            { value: 'off', label: '關閉' },
            { value: 'individual', label: '每個人物不同顏色' },
            { value: 'uniform', label: '統一人名顏色' },
          ]"
          @update:model-value="emit('update:mode', $event)"
      /></label>
      <button
        type="button"
        class="subtitle-button dictionary-exclusions-button"
        @click="excludedOpen = true"
      >
        已排除候選 {{ (book.excluded || []).length }}
      </button>
    </div>
    <div class="dictionary-layout">
      <section class="dictionary-list" aria-label="人物列表">
        <ResourceSearchBar
          search-only
          placeholder="搜尋名稱或別名"
          :search-query="query"
          @update:search-query="query = $event"
        />
        <div class="dictionary-filters" role="group" aria-label="人物確認狀態">
          <button
            v-for="filter in filters"
            :key="filter.value"
            type="button"
            :aria-pressed="status === filter.value"
            @click="status = filter.value"
          >
            {{ filter.label }}
          </button>
        </div>
        <div class="dictionary-people">
          <button
            v-for="item in visiblePeople"
            :key="item.id"
            type="button"
            class="dictionary-person"
            :aria-pressed="person?.id === item.id"
            @click="choose(item)"
          >
            <span
              class="dictionary-color-dot"
              :style="{ backgroundColor: `var(--subtitle-person-${item.color})` }"
              aria-hidden="true"
            ></span>
            <span
              ><strong>{{ personLabel(item) }}</strong
              ><span class="subtitle-help">{{
                [item.name_ja, item.name_en].filter(Boolean).join(' · ')
              }}</span></span
            >
            <svg
              class="w-4 h-4 shrink-0 dictionary-status-icon"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              :aria-label="item.confirmed ? '已確認' : '待確認'"
              role="img"
            >
              <path v-if="item.confirmed" d="m4 10 4 4 8-8" />
              <circle v-else cx="10" cy="10" r="6" />
            </svg>
          </button>
          <p v-if="!visiblePeople.length" class="subtitle-help">沒有符合條件的人物。</p>
        </div>
        <button type="button" class="subtitle-button" :disabled="busy" @click="addPerson">
          新增人物
        </button>
      </section>
      <section class="dictionary-editor" aria-label="人物編輯">
        <button type="button" class="subtitle-button dictionary-back" @click="editing = false">
          返回人物列表
        </button>
        <template v-if="person">
          <div class="dictionary-editor-heading">
            <h3>{{ personLabel(person) }}</h3>
            <span>{{ person.confirmed ? '已確認' : '待確認' }}</span>
            <button
              type="button"
              class="subtitle-button dictionary-delete"
              aria-label="刪除人物"
              :disabled="busy"
              @click="requestDelete"
            >
              <svg
                class="w-4 h-4"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                aria-hidden="true"
              >
                <path d="M3 5h14M7 5V3h6v2M5 5l1 12h8l1-12M8 8v6M12 8v6" />
              </svg>
            </button>
          </div>
          <fieldset :disabled="busy" class="dictionary-fields">
            <div class="subtitle-person-names">
              <label
                v-for="field in ['name_ja', 'name_zh', 'name_en']"
                :key="field"
                class="subtitle-field"
                ><span>{{
                  { name_ja: '日文原名', name_zh: '繁體中文', name_en: '英文' }[field]
                }}</span
                ><input
                  :value="person[field]"
                  maxlength="80"
                  @input="updatePerson({ [field]: $event.target.value })"
              /></label>
            </div>
            <label class="subtitle-field"
              ><span>別名（逗號分隔，不含稱謂）</span
              ><input
                :value="person.aliases.join(', ')"
                @input="
                  updatePerson({
                    aliases: $event.target.value
                      .split(/[,，]/)
                      .map((value) => value.trim())
                      .filter(Boolean),
                  })
                "
            /></label>
            <fieldset class="dictionary-palette">
              <legend>人物顏色</legend>
              <button
                v-for="(label, index) in colorNames"
                :key="index"
                type="button"
                :aria-label="label"
                :aria-pressed="person.color === index"
                :style="{ backgroundColor: `var(--subtitle-person-${index})` }"
                @click="updatePerson({ color: index })"
              >
                <svg
                  v-if="person.color === index"
                  class="w-4 h-4"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  aria-hidden="true"
                >
                  <path d="m4 10 4 4 8-8" />
                </svg>
              </button>
            </fieldset>
            <p class="dictionary-preview">
              <span
                :style="{
                  color: `var(--subtitle-person-${mode === 'uniform' ? 0 : person.color})`,
                }"
                >{{ personLabel(person) }}</span
              >，你今天有空嗎？<small>字幕樣式預覽</small>
            </p>
            <label class="dictionary-confirm-control"
              ><input
                type="checkbox"
                :checked="person.confirmed"
                @change="confirmPerson"
              />確認並標註人物</label
            >
            <details :key="person.id" :open="mergeOpen">
              <summary @click.prevent="mergeOpen = !mergeOpen">合併至其他人物</summary>
              <div v-if="mergeOpen" class="dictionary-merge">
                <CustomSelect
                  v-model="mergeTarget"
                  aria-label="合併對象"
                  :options="[
                    { value: '', label: '選擇保留的人物' },
                    ...book.characters
                      .filter((item) => item.id !== person.id)
                      .map((item) => ({ value: item.id, label: personLabel(item) })),
                  ]"
                />
                <p class="subtitle-help">
                  保留目標人物的
                  ID、名稱、確認狀態及顏色；目前人物的名稱與別名合併成目標別名。儲存後更新字幕映射，不改字幕原文。
                </p>
                <button
                  type="button"
                  class="subtitle-button"
                  :disabled="!mergeTarget"
                  @click="mergePerson"
                >
                  確認合併並保留目標人物
                </button>
              </div>
            </details>
            <details
              :key="person.id + '-occurrences'"
              @toggle="$event.target.open && (occurrences = personOccurrences(video, person))"
            >
              <summary>已載入字幕中的出現紀錄</summary>
              <div v-if="occurrences.length" class="dictionary-occurrences">
                <button
                  v-for="(record, index) in occurrences"
                  :key="index"
                  type="button"
                  @click="seek(record)"
                >
                  <time>{{ formatVideoTime(record.start) }}</time
                  ><span>{{ record.text }}</span>
                </button>
              </div>
              <p v-else class="subtitle-help">
                目前沒有已載入且可可靠匹配的字幕位置。不啟動辨識或翻譯。
              </p>
            </details>
            <details :key="person.id + '-technical'">
              <summary>技術詳情</summary>
              <p class="subtitle-help">人物 ID：{{ person.id }}</p>
            </details>
          </fieldset>
        </template>
        <p v-else class="subtitle-help">選擇或新增人物後編輯。</p>
      </section>
    </div>
    <div class="dictionary-footer">
      <p class="subtitle-help">
        {{ dirty ? '尚未儲存修改' : '所有修改已儲存' }}
      </p>
      <button
        type="button"
        class="subtitle-button dictionary-save"
        :disabled="busy || !dirty"
        @click="emit('save')"
      >
        {{ busy ? '儲存中…' : '儲存詞庫' }}
      </button>
    </div>
    <p v-if="error" class="text-accent-danger" role="alert">{{ error }}</p>
    <SubtitleDialog :show="!!deletion" title="刪除人物" @update:show="deletion = null">
      <p>確定刪除「{{ deletion ? personLabel(deletion) : '' }}」嗎？</p>
      <p class="subtitle-help">
        名稱、別名與色彩標註會在儲存詞庫後移除；原始字幕、翻譯與時間戳不受影響。
      </p>
      <label class="subtitle-context"
        ><input
          v-model="excludeOnDelete"
          type="checkbox"
          :disabled="busy"
        />同時排除此人名候選</label
      >
      <p class="subtitle-help">
        未勾選時，未來仍可能重新辨識；勾選後只在這部影片排除完全相符的名稱。
      </p>
      <p v-if="deletionError" class="text-accent-danger" role="alert">{{ deletionError }}</p>
      <div class="subtitle-actions">
        <button type="button" class="subtitle-button" @click="deletion = null">取消</button
        ><button
          type="button"
          class="subtitle-button dictionary-delete"
          :disabled="busy"
          @click="deletePerson"
        >
          刪除人物
        </button>
      </div>
    </SubtitleDialog>
    <SubtitleDialog v-model:show="excludedOpen" title="已排除候選">
      <p class="subtitle-help">
        僅作用於這部影片。解除後按儲存詞庫，未來的人名辨識便可再次加入候選。
      </p>
      <div class="dictionary-excluded-list">
        <article v-for="entry in book.excluded || []" :key="entry.id">
          <strong>{{ personLabel(entry) }}</strong>
          <p class="subtitle-help">
            {{ [entry.name_ja, entry.name_en, ...entry.aliases].filter(Boolean).join(' · ') }}
          </p>
          <p class="subtitle-help">
            {{
              entry.excluded_at
                ? '排除時間：' + new Date(entry.excluded_at).toLocaleString()
                : '尚未儲存'
            }}
            · 人工刪除並排除
          </p>
          <button
            type="button"
            class="subtitle-button"
            :disabled="busy"
            @click="restoreExcluded(entry.id)"
          >
            解除排除
          </button>
        </article>
        <p v-if="!book.excluded?.length" class="subtitle-help">尚無已排除候選。</p>
      </div>
    </SubtitleDialog>
  </div>
</template>
