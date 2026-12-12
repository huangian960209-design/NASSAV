export function tweetContent(source: unknown, fallback: string): string {
  const note = (
    source as {
      note_tweet?: { note_tweet_results?: { result?: { text?: unknown } } }
    }
  )?.note_tweet?.note_tweet_results?.result?.text
  return typeof note === 'string' ? note : fallback
}
