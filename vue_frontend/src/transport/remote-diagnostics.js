export function summarizePeerStats(report, previous = null) {
  const values = [...report.values()]
  const transport = values.find(
    (value) => value.type === 'transport' && value.selectedCandidatePairId
  )
  const pair = transport
    ? report.get(transport.selectedCandidatePairId)
    : values.find(
        (value) => value.type === 'candidate-pair' && value.state === 'succeeded' && value.nominated
      )
  const local = pair && report.get(pair.localCandidateId)
  const remote = pair && report.get(pair.remoteCandidateId)
  const timestamp = Date.now()
  const sent = Number.isFinite(pair?.bytesSent) ? pair.bytesSent : null
  const received = Number.isFinite(pair?.bytesReceived) ? pair.bytesReceived : null
  const elapsed = previous ? (timestamp - previous.timestamp) / 1000 : 0
  const rate = (value, old) =>
    elapsed > 0 && value != null && old != null && value >= old ? (value - old) / elapsed : null
  return {
    timestamp,
    route:
      local?.candidateType === 'relay' || remote?.candidateType === 'relay'
        ? 'turn'
        : local && remote
          ? 'p2p'
          : 'unknown',
    localCandidate: local?.candidateType || null,
    remoteCandidate: remote?.candidateType || null,
    rttMs: Number.isFinite(pair?.currentRoundTripTime) ? pair.currentRoundTripTime * 1000 : null,
    bytesSent: sent,
    bytesReceived: received,
    sendBytesPerSecond: rate(sent, previous?.bytesSent),
    receiveBytesPerSecond: rate(received, previous?.bytesReceived),
  }
}
