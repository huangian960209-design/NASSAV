<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { actorApi } from '../api'
import { estimateCupFromMeasurements } from '../lib/actor-cup.js'
import { parseActorProfilePaste, parseBustText } from '../lib/actor-profile-paste.js'
import { useToastStore } from '../stores/toast'

const props = defineProps({
  actorId: {
    type: [Number, String],
    required: true,
  },
  profile: {
    type: Object,
    default: () => ({}),
  },
  canRemoveCover: {
    type: Boolean,
    default: false,
  },
  hasCover: {
    type: Boolean,
    default: false,
  },
  coverBusy: {
    type: Boolean,
    default: false,
  },
  importDraft: {
    type: Object,
    default: null,
  },
  libraryWorkCount: {
    type: Number,
    default: 0,
  },
})

const emit = defineEmits(['saved', 'change-cover', 'remove-cover'])
const toastStore = useToastStore()
const open = ref(false)
const saving = ref(false)
const form = ref(blankForm())
const pasteText = ref('')
const pasteHint = ref('')

const current = computed(() => props.profile || {})
const shownCup = computed(() => {
  if (current.value.cup_size) return { cup: current.value.cup_size, estimated: false }
  const cup = estimateCupFromMeasurements(current.value.bust_cm, current.value.waist_cm)
  return { cup, estimated: Boolean(cup) }
})
const hasBasic = computed(() =>
  Boolean(current.value.birthday || current.value.zodiac || current.value.height_cm != null)
)
const hasMeasurements = computed(() =>
  Boolean(
    current.value.bust_cm != null ||
    current.value.waist_cm != null ||
    current.value.hip_cm != null ||
    shownCup.value.cup
  )
)
const hasCatalog = computed(
  () => current.value.catalog_work_count != null || current.value.catalog_photo_count != null
)

const fieldClass =
  'w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-primary)] px-3 py-2 text-base text-[var(--text-primary)] outline-none transition-colors focus:border-[var(--accent-primary)]'

function blankForm() {
  return {
    name_zh: '',
    name_en: '',
    birthday: '',
    height_cm: '',
    bust_text: '',
    waist_cm: '',
    hip_cm: '',
    catalog_work_count: '',
    catalog_photo_count: '',
  }
}

function bustText(bust, cup) {
  const letter = String(cup || '').trim()
  if (bust == null || bust === '') return letter
  return `${bust}${letter}`
}

function formatBirthday(value) {
  const [year, month, day] = String(value || '').split('-')
  if (!year || !month || !day) return value
  return `${year}/${month.padStart(2, '0')}/${day.padStart(2, '0')}`
}

function applyPaste(text) {
  const parsed = parseActorProfilePaste(text)
  const filled = []
  if (parsed.birthday) {
    form.value.birthday = parsed.birthday
    filled.push('生日')
  }
  if (parsed.height_cm != null) {
    form.value.height_cm = String(parsed.height_cm)
    filled.push('身長')
  }
  if (parsed.bust_cm != null || parsed.cup_size) {
    const existing = parseBustText(form.value.bust_text)
    const bust = parsed.bust_cm != null ? parsed.bust_cm : existing.bust
    const cup = parsed.cup_size || existing.cup || ''
    form.value.bust_text = bust == null ? cup : `${bust}${cup}`
    filled.push(parsed.cup_size ? '胸圍與罩杯' : '胸圍')
  }
  if (parsed.waist_cm != null) {
    form.value.waist_cm = String(parsed.waist_cm)
    filled.push('腰圍')
  }
  if (parsed.hip_cm != null) {
    form.value.hip_cm = String(parsed.hip_cm)
    filled.push('臀圍')
  }
  if (parsed.catalog_work_count != null) {
    form.value.catalog_work_count = String(parsed.catalog_work_count)
    filled.push('作品數')
  }
  if (parsed.catalog_photo_count != null) {
    form.value.catalog_photo_count = String(parsed.catalog_photo_count)
    filled.push('寫真數')
  }
  pasteHint.value = filled.length ? `已填入${filled.join('、')}` : ''
}

function applyImportDraft(draft) {
  startEdit()
  if (draft.name_zh && !String(form.value.name_zh || '').trim()) {
    form.value.name_zh = draft.name_zh
  }
  if (draft.name_en) form.value.name_en = draft.name_en
  if (draft.birthday) form.value.birthday = draft.birthday
  if (draft.height_cm != null) form.value.height_cm = String(draft.height_cm)
  if (draft.bust_cm != null || draft.cup_size) {
    form.value.bust_text = `${draft.bust_cm ?? ''}${draft.cup_size || ''}`
  }
  if (draft.waist_cm != null) form.value.waist_cm = String(draft.waist_cm)
  if (draft.hip_cm != null) form.value.hip_cm = String(draft.hip_cm)
  pasteHint.value = '已從 JavRate 帶入，確認後按儲存'
}

function startEdit() {
  pasteText.value = ''
  pasteHint.value = ''
  form.value = {
    name_zh: current.value.name_zh || '',
    name_en: current.value.name_en || '',
    birthday: current.value.birthday || '',
    height_cm: current.value.height_cm ?? '',
    bust_text: bustText(current.value.bust_cm, current.value.cup_size),
    waist_cm: current.value.waist_cm ?? '',
    hip_cm: current.value.hip_cm ?? '',
    catalog_work_count: current.value.catalog_work_count ?? '',
    catalog_photo_count: current.value.catalog_photo_count ?? '',
  }
  open.value = true
}

function closeDialog() {
  if (saving.value) return
  open.value = false
}

function numberOrNull(value) {
  if (value === '' || value == null) return null
  const number = Number(value)
  return Number.isInteger(number) ? number : value
}

const formCup = computed(() => {
  const parsed = parseBustText(form.value.bust_text)
  if (parsed.invalid) return { cup: '', estimated: false, invalid: true }
  if (parsed.cup) return { cup: parsed.cup, estimated: false, invalid: false }
  const cup = estimateCupFromMeasurements(parsed.bust, form.value.waist_cm)
  return { cup, estimated: Boolean(cup), invalid: false }
})

function bustForSave() {
  return parseBustText(form.value.bust_text)
}

async function save() {
  const bust = bustForSave()
  if (bust.invalid) {
    toastStore.error('胸圍請填數字，或在數字後加上罩杯字母，例如 88D')
    return
  }
  saving.value = true
  try {
    const response = await actorApi.updateProfile(props.actorId, {
      name_zh: String(form.value.name_zh || '').trim(),
      name_en: String(form.value.name_en || '').trim(),
      birthday: form.value.birthday || null,
      height_cm: numberOrNull(form.value.height_cm),
      bust_cm: bust.bust,
      waist_cm: numberOrNull(form.value.waist_cm),
      hip_cm: numberOrNull(form.value.hip_cm),
      cup_size: formCup.value.cup,
      catalog_work_count: numberOrNull(form.value.catalog_work_count),
      catalog_photo_count: numberOrNull(form.value.catalog_photo_count),
    })
    emit('saved', response.data)
    toastStore.success('已更新個人資料')
    open.value = false
  } catch (error) {
    toastStore.error(error?.message || '更新個人資料失敗')
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  if (props.importDraft) applyImportDraft(props.importDraft)
})

watch(open, (shown) => {
  document.body.style.overflow = shown ? 'hidden' : ''
})

onBeforeUnmount(() => {
  document.body.style.overflow = ''
})
</script>

<template>
  <section class="actor-hero__facts">
    <div class="actor-hero__zone">
      <div class="actor-hero__heading">
        <p class="actor-hero__kicker">Personal</p>
        <h2 class="actor-hero__zone-title">個人資料</h2>
      </div>
      <dl v-if="hasBasic" class="actor-hero__rows">
        <div v-if="current.birthday">
          <dt>生日</dt>
          <dd>{{ formatBirthday(current.birthday) }}</dd>
        </div>
        <div v-if="current.zodiac">
          <dt>星座</dt>
          <dd>{{ current.zodiac }}</dd>
        </div>
        <div v-if="current.height_cm != null">
          <dt>身高</dt>
          <dd>{{ current.height_cm }} cm</dd>
        </div>
      </dl>
      <p v-else class="actor-hero__empty">尚未填寫個人資料</p>
    </div>

    <div class="actor-hero__zone">
      <div class="actor-hero__heading">
        <p class="actor-hero__kicker">Measurements</p>
        <h2 class="actor-hero__zone-title">身體資訊</h2>
      </div>
      <dl v-if="hasMeasurements" class="actor-hero__rows">
        <div v-if="current.bust_cm != null">
          <dt>胸圍</dt>
          <dd>{{ current.bust_cm }} cm</dd>
        </div>
        <div v-if="current.waist_cm != null">
          <dt>腰圍</dt>
          <dd>{{ current.waist_cm }} cm</dd>
        </div>
        <div v-if="current.hip_cm != null">
          <dt>臀圍</dt>
          <dd>{{ current.hip_cm }} cm</dd>
        </div>
        <div v-if="shownCup.cup">
          <dt>罩杯</dt>
          <dd>{{ shownCup.estimated ? `約 ${shownCup.cup}` : shownCup.cup }}</dd>
        </div>
      </dl>
      <p v-else class="actor-hero__empty">尚未填寫</p>
    </div>

    <div class="actor-hero__zone actor-hero__actions">
      <div class="actor-hero__count">
        <svg class="actor-hero__count-icon" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="1.75"
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
        <p class="actor-hero__count-value">{{ libraryWorkCount }}</p>
        <p class="actor-hero__count-label">部作品</p>
        <p v-if="hasCatalog" class="actor-hero__catalog">
          <span v-if="current.catalog_work_count != null"
            >收錄 {{ current.catalog_work_count }} 部</span
          >
          <span
            v-if="current.catalog_work_count != null && current.catalog_photo_count != null"
            class="actor-hero__dot"
            aria-hidden="true"
            >·</span
          >
          <span v-if="current.catalog_photo_count != null"
            >{{ current.catalog_photo_count }} 張寫真</span
          >
        </p>
      </div>
      <button
        type="button"
        class="actor-hero__edit glass-spring-btn"
        aria-label="編輯資料"
        @click="startEdit"
      >
        <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L8 18l-4 1 1-4 11.5-11.5z"
          />
        </svg>
        編輯
      </button>
    </div>

    <Teleport to="body">
      <div
        v-if="open"
        class="fixed inset-0 z-[10000] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        @click.self="closeDialog"
      >
        <section
          class="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-white/10 bg-[var(--bg-secondary)] p-5 shadow-lg"
          role="dialog"
          aria-modal="true"
          aria-labelledby="actor-profile-title"
        >
          <div class="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 id="actor-profile-title" class="text-lg font-semibold text-[var(--text-primary)]">
                個人資料
              </h2>
              <p class="mt-1 text-sm text-[var(--text-muted)]">年齡與星座會依生日自動計算</p>
            </div>
            <button
              type="button"
              class="rounded-lg p-2 text-[var(--text-muted)] transition-colors hover:bg-white/5 hover:text-[var(--text-primary)]"
              aria-label="關閉"
              :disabled="saving"
              @click="closeDialog"
            >
              <svg class="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>

          <form class="grid gap-4" @submit.prevent="save">
            <div class="grid gap-2">
              <p class="text-sm text-[var(--text-secondary)]">封面照片</p>
              <div class="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors duration-200 hover:bg-[var(--bg-white-5)] disabled:cursor-not-allowed disabled:opacity-60"
                  style="
                    color: var(--accent-primary);
                    border-color: color-mix(in srgb, var(--accent-primary) 35%, transparent);
                  "
                  :disabled="coverBusy"
                  title="支援 JPG、PNG、WebP、GIF，最大 5 MB"
                  @click="emit('change-cover')"
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                    />
                  </svg>
                  {{ coverBusy ? '處理中…' : hasCover ? '更換封面照片' : '上傳封面照片' }}
                </button>
                <button
                  v-if="canRemoveCover"
                  type="button"
                  class="inline-flex min-h-11 items-center rounded-lg px-3 py-2 text-sm text-[var(--text-muted)] transition-colors duration-200 hover:bg-[var(--bg-white-5)] hover:text-[var(--text-primary)] disabled:opacity-60"
                  :disabled="coverBusy"
                  @click="emit('remove-cover')"
                >
                  移除自訂封面
                </button>
              </div>
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
                中文名
                <input
                  v-model="form.name_zh"
                  type="text"
                  maxlength="80"
                  placeholder="例如 彌生美月"
                  :class="fieldClass"
                />
              </label>
              <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
                英文名
                <input
                  v-model="form.name_en"
                  type="text"
                  maxlength="80"
                  placeholder="例如 Mizuki Yayoi"
                  :class="fieldClass"
                />
              </label>
            </div>
            <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
              貼上整段資料
              <textarea
                v-model="pasteText"
                rows="6"
                placeholder="生日:&#10;2000年9月18日&#10;158cm / 35D - 22 - 33&#10;三圍:&#10;胸 88D 腰 58 臀 87"
                :class="fieldClass"
                @input="applyPaste($event.target.value)"
              />
              <span v-if="pasteHint" class="text-xs text-[var(--text-muted)]">{{ pasteHint }}</span>
            </label>
            <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
              生日
              <input v-model="form.birthday" type="date" :class="fieldClass" />
            </label>
            <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
              身長（cm）
              <input
                v-model="form.height_cm"
                type="number"
                min="100"
                max="250"
                :class="fieldClass"
              />
            </label>
            <div class="grid gap-3 sm:grid-cols-3">
              <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
                胸圍
                <input
                  v-model="form.bust_text"
                  type="text"
                  maxlength="8"
                  placeholder="88D"
                  :class="fieldClass"
                />
              </label>
              <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
                腰圍
                <input
                  v-model="form.waist_cm"
                  type="number"
                  min="40"
                  max="200"
                  :class="fieldClass"
                />
              </label>
              <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
                臀圍
                <input v-model="form.hip_cm" type="number" min="40" max="200" :class="fieldClass" />
              </label>
            </div>
            <p class="text-sm text-[var(--text-muted)]">
              罩杯
              <span class="ml-2 text-base font-medium text-[var(--text-primary)]">{{
                formCup.cup ? (formCup.estimated ? `約 ${formCup.cup}` : formCup.cup) : '—'
              }}</span>
              <span class="ml-2">有填字母就用填入的罩杯；沒填才用胸圍 −（腰圍 + 3.8）估算</span>
            </p>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
                收錄作品數
                <input
                  v-model="form.catalog_work_count"
                  type="number"
                  min="0"
                  max="100000"
                  :class="fieldClass"
                />
              </label>
              <label class="grid gap-1.5 text-sm text-[var(--text-secondary)]">
                收錄寫真數
                <input
                  v-model="form.catalog_photo_count"
                  type="number"
                  min="0"
                  max="100000"
                  :class="fieldClass"
                />
              </label>
            </div>
            <div class="mt-2 flex justify-end gap-3">
              <button
                type="button"
                class="inline-flex min-h-11 items-center rounded-lg px-4 py-2 text-sm text-[var(--text-secondary)] transition-colors duration-200 hover:bg-[var(--bg-white-5)]"
                :disabled="saving"
                @click="closeDialog"
              >
                取消
              </button>
              <button
                type="submit"
                class="btn-primary-surface inline-flex min-h-11 items-center rounded-lg px-5 py-2 text-sm font-medium text-white transition-colors duration-200 disabled:opacity-60"
                :disabled="saving"
              >
                {{ saving ? '儲存中…' : '儲存' }}
              </button>
            </div>
          </form>
        </section>
      </div>
    </Teleport>
  </section>
</template>

<style scoped>
.actor-hero__facts {
  display: contents;
}

.actor-hero__zone {
  display: grid;
  grid-row: 1 / span 2;
  grid-template-rows: subgrid;
  align-items: start;
  min-width: 0;
  padding-inline: clamp(0.9rem, 1.8cqi, 1.75rem);
  border-left: 1px solid
    var(--actor-hero-rule, color-mix(in srgb, var(--text-primary) 8%, transparent));
}

.actor-hero__zone:nth-child(1) {
  grid-column: 2;
}

.actor-hero__zone:nth-child(2) {
  grid-column: 3;
}

.actor-hero__actions {
  display: flex;
  grid-column: 4;
  grid-row: 1 / span 2;
  flex-direction: column;
  align-items: center;
  align-self: stretch;
  justify-content: center;
  text-align: center;
}

.actor-hero__kicker {
  margin: 0;
  color: var(--text-muted);
  font-size: clamp(0.72rem, 1cqi, 0.84rem);
  font-weight: 600;
  letter-spacing: 0.16em;
  line-height: 1.2;
  text-transform: uppercase;
}

.actor-hero__zone-title {
  margin: 0.28rem 0 0;
  color: var(--text-primary);
  font-size: clamp(1.05rem, 1.66cqi, 1.3125rem);
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.3;
}

.actor-hero__rows {
  display: grid;
  gap: clamp(0.42rem, 0.85cqi, 0.68rem);
  margin-top: clamp(0.9rem, 1.5cqi, 1.25rem);
}

.actor-hero__rows > div {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  column-gap: clamp(0.75rem, 1.4cqi, 1.35rem);
  align-items: baseline;
}

.actor-hero__rows dt {
  color: var(--text-muted);
  font-size: clamp(0.95rem, 1.425cqi, 1.125rem);
  line-height: 1.4;
}

.actor-hero__rows dd {
  min-width: 0;
  color: var(--text-primary);
  font-size: clamp(1.05rem, 1.66cqi, 1.3125rem);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.actor-hero__empty {
  margin: clamp(0.9rem, 1.5cqi, 1.25rem) 0 0;
  color: var(--text-muted);
  font-size: clamp(1rem, 1.3cqi, 1.15rem);
}

.actor-hero__count {
  display: flex;
  flex-direction: column;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}

.actor-hero__count-icon {
  width: 1.6rem;
  height: 1.6rem;
  color: var(--text-muted);
}

.actor-hero__count-value {
  margin: 0.2rem 0 0;
  color: var(--text-primary);
  font-size: clamp(2.75rem, 5.38cqi, 4.25rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.045em;
  line-height: 0.95;
}

.actor-hero__count-label {
  margin: 0.2rem 0 0;
  color: var(--text-muted);
  font-size: clamp(0.95rem, 1.25cqi, 1.12rem);
  letter-spacing: 0.04em;
}

.actor-hero__catalog {
  margin: 0.55rem 0 0;
  max-width: 100%;
  color: var(--text-muted);
  font-size: clamp(0.82rem, 1.1cqi, 0.95rem);
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.actor-hero__dot {
  margin-inline: 0.3rem;
}

.actor-hero__edit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  max-width: 100%;
  min-height: 2.75rem;
  margin-top: clamp(0.85rem, 1.5cqi, 1.2rem);
  padding: 0.5rem 1.05rem;
  border-radius: 0.9rem;
  font-size: 1rem;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
}

@container actor-hero (max-width: 48rem) {
  .actor-hero__zone:nth-child(n) {
    display: flex;
    grid-column: 1;
    grid-row: auto;
    grid-template-rows: none;
    flex-direction: column;
    align-items: flex-start;
    align-self: stretch;
    justify-content: flex-start;
    padding: clamp(1.1rem, 3cqi, 1.45rem) 0.35rem;
    border-top: 1px solid
      var(--actor-hero-rule, color-mix(in srgb, var(--text-primary) 8%, transparent));
    border-left: 0;
    text-align: left;
  }

  .actor-hero__count {
    align-items: flex-start;
  }
}
</style>
