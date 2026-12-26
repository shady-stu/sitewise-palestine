// All visitors share one paid key. Only questions that reach the model count.
// The map and the ready-made answers have no limit.
export function createChatLimits({
  perMinute = 20,
  perDay = 150,
  concurrent = 4,
} = {}) {
  const starts = []
  let active = 0
  return function reserve(now = Date.now()) {
    while (starts.length && now - starts[0] >= 86400000) starts.shift()
    if (starts.length >= perDay)
      return {
        error:
          'The AI chat has reached its daily limit. The map and basic answers still work.',
        retry: Math.ceil((starts[0] + 86400000 - now) / 1000),
      }
    const oldest = starts.at(-perMinute)
    if (oldest !== undefined && now - oldest < 60000)
      return {
        error: 'Chat is busy. Please try again in a minute.',
        retry: Math.ceil((oldest + 60000 - now) / 1000),
      }
    if (active >= concurrent)
      return {
        error:
          'Others are asking right now. Please try again in a few seconds.',
        retry: 5,
      }
    starts.push(now)
    active++
    return {
      release: () => {
        active--
      },
    }
  }
}
