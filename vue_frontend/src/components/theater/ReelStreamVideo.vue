<script setup>
import { onBeforeUnmount, ref } from 'vue'
import { downloadApi } from '../../api/index.js'
import { releaseTheaterVideo, theaterStreamIdentity } from '../../lib/theater-stream-prepare.js'

const videoRef = ref(null)

onBeforeUnmount(() => {
  const video = videoRef.value
  const src = video?.currentSrc || video?.getAttribute?.('src') || ''
  releaseTheaterVideo(video)
  const identity = theaterStreamIdentity(src)
  if (identity) void downloadApi.releaseLookahead(identity.avid, identity.cue).catch(() => {})
})
</script>

<template>
  <video ref="videoRef" />
</template>
