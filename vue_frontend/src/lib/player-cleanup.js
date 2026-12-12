// Detached theater videos can retain decoder work and streaming connections.
export function pruneDetachedPlayers(players, release) {
  for (const [video, tracker] of players) {
    if (video.isConnected) continue
    players.delete(video)
    try {
      tracker.stop()
    } finally {
      if (tracker.theater) release(video)
    }
  }
}
