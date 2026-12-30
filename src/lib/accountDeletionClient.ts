import { ensureSession, getWorkingClient, supabase, SUPABASE_URL, SUPABASE_ANON_KEY, localStorageKey } from './supabase'
import {
  beginAccountDeletionAttempt, confirmAccountDeletion, discardUnstartedAccountDeletion,
  finishAccountDeletionAttempt, getPendingAccountDeletion, prepareAccountDeletion,
  getConfirmedAccountDeletionReloadUrl,
  withAccountDeletionLock,
  type AccountDeletionReceipt,
} from './accountDeletionReceipt'
import { clearLocalOutboxForSender } from './localMessageOutbox'
import { invalidatePrivateMediaUrls } from './privateMediaUrls'
import { cleanupDeletedAccountLocalState, replaceDeletedAccountPage } from './accountDeletionCleanup'
import { requireAccountDeletionProtocol } from './accountDeletionProtocol'

type DeletionSessionResponse = {
  data: { session: { user: { id: string }; access_token?: string } | null }
  error: unknown
}

const withTimeout = async <T>(promise: PromiseLike<T>, ms: number, message: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms) }),
    ])
  } finally { if (timer) clearTimeout(timer) }
}

async function requireDeletionConfirmation(data: unknown, error: any, pending: AccountDeletionReceipt) {
  if (error) {
    // FunctionsHttpError keeps the server's useful retry/partial-cleanup detail
    // on its Response. Preserve that message instead of a generic HTTP failure.
    let detail: unknown
    const response = error.context as Response | undefined
    if (response && typeof response.json === 'function') {
      try {
        detail = await (typeof response.clone === 'function' ? response.clone() : response).json()
      } catch {
        // Network/proxy errors may have no JSON body.
      }
    }
    const message = detail && typeof detail === 'object' && 'error' in detail
      ? detail.error
      : null
    // Only an explicit server statement may discard a request. A timeout or
    // generic 401/403 may occur after the durable job was created.
    if (detail && typeof detail === 'object' && 'deletionStarted' in detail && detail.deletionStarted === false) {
      discardUnstartedAccountDeletion(pending.receipt)
    }
    throw new Error(typeof message === 'string' && message.length <= 1000
      ? message
      : error.message || 'Account deletion failed. Try again.')
  }

  if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string') {
    throw new Error(data.error)
  }

  if (!data || typeof data !== 'object' || !('ok' in data) || data.ok !== true) {
    throw new Error('Account deletion was not confirmed. Try again before signing out.')
  }

  confirmAccountDeletion(pending.receipt)
  const sessionResult = await withTimeout<DeletionSessionResponse>(supabase.auth.getSession(), 2000, 'Session lookup timed out').catch(() => null)
  const current = sessionResult?.error === null ? sessionResult.data : undefined
  clearLocalOutboxForSender(pending.userId)
  const cleanup = cleanupDeletedAccountLocalState(pending.userId, current ? current.session?.user.id ?? null : undefined, localStorageKey)
  if (cleanup.clearedSharedCaches) invalidatePrivateMediaUrls()
  if (cleanup.reloadDeletedSession) {
    const url = getConfirmedAccountDeletionReloadUrl(pending.receipt)
    if (url) replaceDeletedAccountPage(url)
  }
}

export const deleteCurrentAccount = (expectedOwnerId: string) => withAccountDeletionLock(async () => {
  if (!await withTimeout(ensureSession(true), 20_000, 'Session check timed out. Try again.')) throw new Error('Sign in again before deleting your account.')
  const workingClient = await getWorkingClient()
  const { data: auth, error: authError } = await withTimeout<{ data: { user: { id: string } | null }; error: unknown }>(workingClient.auth.getUser(), 5000, 'Sign-in check timed out. Try again.')
  if (authError || !auth.user?.id) throw new Error('Sign in again before deleting your account.')
  if (auth.user.id !== expectedOwnerId) throw new Error('Your account changed. Open Account settings and try again.')
  // Never create a recovery receipt or send DELETE to a legacy handler that
  // cannot honor it. The probe contains no deletion confirmation or identity.
  await requireAccountDeletionProtocol(SUPABASE_URL, SUPABASE_ANON_KEY)
  const pending = prepareAccountDeletion(auth.user.id)
  beginAccountDeletionAttempt(pending.receipt)
  try {
    const { data, error } = await withTimeout<{ data: unknown; error: any }>(workingClient.functions.invoke('delete-account', {
      body: { confirm: 'DELETE', receipt: pending.receipt, expectedUserId: pending.userId },
      timeout: 120_000,
    }), 125_000, 'The deletion request timed out. Your saved request can be retried safely.')
    await requireDeletionConfirmation(data, error, pending)
    finishAccountDeletionAttempt(undefined, pending.receipt)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Account deletion could not be confirmed. Retry to finish.'
    finishAccountDeletionAttempt(message, pending.receipt)
    throw error
  }
})

/** Continues only the account-deletion intent that the member already confirmed. */
export const retryPendingAccountDeletion = () => withAccountDeletionLock(async () => {
  const pending = getPendingAccountDeletion()
  if (!pending) throw new Error('No pending deletion was found in this browser. Contact privacy@shadochat.online if you need help.')
  beginAccountDeletionAttempt(pending.receipt)
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 120_000)
  try {
    // Preserve the existing receipt if the backend is unavailable or has rolled
    // back. In particular, do not send a matching account JWT with DELETE first.
    await requireAccountDeletionProtocol(SUPABASE_URL, SUPABASE_ANON_KEY)
    // If the first request never reached the server, the same account may
    // authorize that saved request now. Never attach another account's JWT.
    const sessionResult = await withTimeout<DeletionSessionResponse>(supabase.auth.getSession(), 2000, 'Session lookup timed out').catch(() => null)
    const current = sessionResult?.error === null ? sessionResult.data : undefined
    if (current?.session && current.session.user.id !== pending.userId) {
      throw new Error('Sign out of the other account before continuing this deletion.')
    }
    const headers: Record<string, string> = { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' }
    if (current?.session?.user.id === pending.userId && current.session.access_token) {
      headers.Authorization = `Bearer ${current.session.access_token}`
    }
    const response = await fetch(`${SUPABASE_URL}/functions/v1/delete-account`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ confirm: 'DELETE', receipt: pending.receipt, expectedUserId: pending.userId }),
      credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      signal: controller.signal,
    })
    const data = await response.clone().json().catch(() => null)
    await requireDeletionConfirmation(data, response.ok ? null : { context: response, message: 'Account deletion could not be confirmed. Retry to finish.' }, pending)
    finishAccountDeletionAttempt(undefined, pending.receipt)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Account deletion could not be confirmed. Retry to finish.'
    finishAccountDeletionAttempt(message, pending.receipt)
    throw error
  } finally {
    clearTimeout(timeout)
  }
})
