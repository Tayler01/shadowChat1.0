// Each service has its own deadline, including body decoding. Abort the
// underlying fetch and settle the UI even if a transport ignores cancellation.
export const WEATHER_TIMEOUT_MS = 12_000

export function weatherRequest<T>(run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const timer = window.setTimeout(cancel, WEATHER_TIMEOUT_MS)
  const cancelled = new Promise<never>((_, reject) => {
    controller.signal.addEventListener('abort', () => reject(new Error('Weather request interrupted')), { once: true })
  })
  const result = Promise.race([run(controller.signal), cancelled]).finally(() => window.clearTimeout(timer))
  return { result, cancel }
}
