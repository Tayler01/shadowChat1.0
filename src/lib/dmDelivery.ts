// A timeout before dispatch can safely offer a retry. Once an insert was sent,
// the server may still confirm it, even after the browser loses the response.
export class DMDeliveryPending extends Error {}

export async function runDMDelivery<T>(
  timeout: number,
  send: (check: () => void, dispatch: () => void) => Promise<T>,
  sameOwner: () => boolean,
  onDispatch: () => void,
) {
  let expired = false
  let submitted = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = Date.now() + timeout
  const check = () => {
    if (expired || Date.now() >= deadline) throw new Error('The message timed out before sending. Please retry.')
    if (!sameOwner()) throw new Error('The account changed before delivery.')
  }
  const dispatch = () => {
    check()
    if (!submitted) onDispatch()
    submitted = true
  }
  try {
    return await Promise.race([
      send(check, dispatch),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          expired = true
          reject(new Error('The message timed out before sending. Please retry.'))
        }, timeout)
      }),
    ])
  } catch (error) {
    const problem = error as { status?: number; message?: string; code?: string }
    const uncertain = expired || problem?.status === 0 || (problem?.status ?? 0) >= 500 ||
      /network|fetch|timed? ?out|connection|abort|load failed|missing receipt/i.test(problem?.message ?? '')
    if (submitted && uncertain) throw new DMDeliveryPending('Delivery has not been confirmed.')
    throw error
  } finally {
    clearTimeout(timer)
  }
}
