<script setup>
import { computed } from 'vue'
import { activeSubtitleJob } from '../../lib/subtitles.js'
import { subtitleProgress, subtitleTimingEvidence } from '../../lib/subtitle-progress.js'
import { subtitleOperationLabel } from '../../lib/subtitle-dictionary.js'
const props = defineProps({ job: { type: Object, default: null }, busy: Boolean })
defineEmits(['cancel', 'retry'])
const progressView = computed(() => subtitleProgress(props.job))
const active = computed(() => activeSubtitleJob(props.job))
</script>
<template>
  <section
    v-if="progressView"
    class="subtitle-progress"
    :class="{ 'is-complete': progressView.done }"
    aria-label="字幕任務狀態"
  >
    <div class="subtitle-progress-heading" role="status">
      <span>{{ progressView.label }}<span v-if="job.no_speech"> · 未偵測到語音</span></span>

      <span
        v-if="progressView.running && !progressView.indeterminate && progressView.percent !== null"
        >階段進度 {{ progressView.percent }}%</span
      >
      <span v-else-if="progressView.running">處理中</span>
    </div>
    <div
      v-if="progressView.running"
      class="subtitle-progress-track"
      role="progressbar"
      :aria-label="progressView.label"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="
        progressView.indeterminate
          ? undefined
          : progressView.running || progressView.done
            ? (progressView.percent ?? undefined)
            : undefined
      "
      :aria-valuetext="
        progressView.indeterminate ? '目前階段處理中，進度尚不可計算' : progressView.label
      "
    >
      <div
        class="subtitle-progress-fill"
        :class="{
          'is-indeterminate': progressView.indeterminate,
          'is-stopped': !progressView.running && !progressView.done,
        }"
        :style="{
          width: progressView.indeterminate ? '35%' : `${progressView.percent ?? 0}%`,
        }"
      />
    </div>
    <div v-if="active || ['failed', 'cancelled'].includes(job.state)" class="subtitle-actions">
      <button
        v-if="active"
        type="button"
        class="subtitle-button"
        :disabled="busy || job.state === 'cancelling'"
        @click="$emit('cancel')"
      >
        取消工作
      </button>
      <button
        v-if="['failed', 'cancelled'].includes(job.state)"
        type="button"
        class="subtitle-button"
        :disabled="busy"
        @click="$emit('retry')"
      >
        重試此任務
      </button>
    </div>
    <p v-if="job.error" class="text-accent-danger" role="alert">{{ job.error }}</p>
    <p v-if="job.state === 'cancelled'" class="subtitle-help">已取消；現有字幕與可用快取仍保留。</p>
    <details :key="job.attempt + ':' + job.state" class="subtitle-models">
      <summary>任務詳情</summary>
      <p class="subtitle-help">任務：{{ subtitleOperationLabel(job.operation || 'generate') }}</p>
      <ol class="subtitle-progress-steps" aria-label="字幕處理階段">
        <li
          v-for="step in progressView.steps"
          :key="step.key"
          :class="{ 'is-current': step.current, 'is-complete': step.complete }"
          :aria-current="step.current ? 'step' : undefined"
        >
          <svg
            v-if="step.complete"
            class="h-3 w-3"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 16 16"
            aria-hidden="true"
          >
            <path
              d="m3 8 3 3 7-7"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          {{ step.label }}
        </li>
      </ol>
      <p class="subtitle-help">各階段分別回報進度；前置階段可沿用既有字幕或模型。</p>
      <p v-if="job.quality_report?.asr" class="subtitle-help">
        Whisper 運算紀錄：
        {{
          [...new Set(job.quality_report.asr.events?.map((event) => event.device).filter(Boolean))]
            .map((device) =>
              device === 'cuda' ? 'CUDA GPU' : device === 'cpu' ? 'CPU' : '未記錄裝置'
            )
            .join('、') || '未記錄新的 Whisper 推論'
        }}
        <span v-if="job.quality_report.asr.fallback_reason">
          ；CPU 備援原因：{{ job.quality_report.asr.fallback_reason }}
        </span>
      </p>
      <p v-if="job.quality_report?.skipped_manual" class="subtitle-help">
        已保留手動日文字幕，未進行局部改寫。
      </p>
      <p v-if="job.quality_report?.timing?.skipped_manual" class="subtitle-help">
        已保留手動日文字幕，未重新分段。
      </p>
      <p
        v-for="line in subtitleTimingEvidence(job.quality_report?.timing)"
        :key="line"
        class="subtitle-help"
      >
        {{ line }}
      </p>
      <p v-if="job.quality_report?.timing?.warnings" class="subtitle-help">
        時間軸檢查：過長 {{ job.quality_report.timing.warnings.long }} 段、閱讀速度過高
        {{ job.quality_report.timing.warnings.fast }} 段。警示不代表已驗證真實語音同步。
      </p>
      <p v-if="job.quality_report?.examined" class="subtitle-help">
        已局部複核 {{ job.quality_report.examined }} 段，更新
        {{ job.quality_report.repaired || 0 }} 條字幕；時間軸保持不變。
      </p>
    </details>
  </section>
</template>
