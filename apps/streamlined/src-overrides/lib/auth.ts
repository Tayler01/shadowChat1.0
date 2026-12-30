import { ensureSession, getWorkingClient, supabase, updateUserPresence } from './supabase'
import { ensureProfileOwner, type ProfileEdit } from '../../../../src/lib/profileEdits'
import type { User as SupabaseAuthUser } from '@supabase/supabase-js'
import type { AuthenticatedUser, User as PublicUser } from './supabase'
import {
  pickPublicProfile,
  PUBLIC_PROFILE_SELECT,
} from '../../../../supabase/functions/_shared/public-profile'
import { optimizeImageFile } from '../../../../src/lib/imageOptimization'
import { createStoredImageAsset } from '../../../../src/lib/mediaAssets'
import {
  AVATAR_UPLOAD_RULE,
  BANNER_UPLOAD_RULE,
  sanitizeUploadFileName,
  validateUpload,
} from '../../../../src/lib/uploadLimits'

const AVATAR_BUCKET = 'avatars'
const BANNER_BUCKET = 'banners'

const PROFILE_RETRY_DELAY_MS = 250
const PROFILE_RETRY_ATTEMPTS = 8
const AUTH_USER_LOOKUP_TIMEOUT_MS = 5000
const PROFILE_LOOKUP_TIMEOUT_MS = 6000
export interface AuthUser extends SupabaseAuthUser {
  user_metadata: {
    username?: string
    display_name?: string
    avatar_url?: string
  }
}

export interface SignUpData {
  email: string
  password: string
  username: string
  inviteCode: string
}

export interface SignInData {
  email: string
  password: string
}

export interface SignUpResult {
  user: SupabaseAuthUser | null
  profile: AuthenticatedUser | null
  session: unknown | null
}

const OFFICIAL_APP_ORIGIN = 'https://shadochat.online'
const LEGACY_NETLIFY_APP_ORIGIN = 'https://shadowchat-1-0.netlify.app'

const getAuthRedirectOrigin = () => {
  if (typeof window === 'undefined') {
    return OFFICIAL_APP_ORIGIN
  }

  const { origin } = window.location
  if (origin === LEGACY_NETLIFY_APP_ORIGIN) {
    return OFFICIAL_APP_ORIGIN
  }

  return origin || OFFICIAL_APP_ORIGIN
}

const getAuthRedirectTo = (mode?: 'verified' | 'reset-password') => {
  const url = new URL(getAuthRedirectOrigin())
  if (mode) {
    url.searchParams.set('auth', mode)
  }
  return url.toString()
}

const wait = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms))

const withTimeout = async <T>(promise: PromiseLike<T>, ms: number, message: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms) }),
    ])
  } finally { if (timer) clearTimeout(timer) }
}

const fetchUserProfileWithRetry = async (
  userId: string,
  authEmail: string,
  clientOverride?: any
): Promise<AuthenticatedUser | null> => {
  const client = clientOverride ?? await getWorkingClient()

  for (let attempt = 0; attempt < PROFILE_RETRY_ATTEMPTS; attempt += 1) {
    const { data, error } = await withTimeout<{ data: PublicUser | null; error: any }>(
      client
        .from('users')
        .select(PUBLIC_PROFILE_SELECT)
        .eq('id', userId)
        .maybeSingle() as PromiseLike<{ data: PublicUser | null; error: any }>,
      PROFILE_LOOKUP_TIMEOUT_MS,
      `Profile lookup timeout after ${PROFILE_LOOKUP_TIMEOUT_MS}ms`
    )

    if (data) {
      return {
        ...pickPublicProfile(data as unknown as Record<string, unknown>),
        email: authEmail,
      } as unknown as AuthenticatedUser
    }

    if (error && error.code !== 'PGRST116') {
      throw error
    }

    if (attempt < PROFILE_RETRY_ATTEMPTS - 1) {
      await wait(PROFILE_RETRY_DELAY_MS)
    }
  }

  return null
}

export const signUp = async ({
  email,
  password,
  username,
  inviteCode,
}: SignUpData): Promise<SignUpResult> => {
  const normalizedUsername = username.trim().toLowerCase()
  const normalizedInviteCode = inviteCode.trim()

  if (!normalizedUsername) {
    throw new Error('Username is required')
  }

  if (!normalizedInviteCode) {
    throw new Error('Invite code is required')
  }

  const { data: isAvailable, error: availabilityError } = await supabase.rpc(
    'is_username_available',
    { candidate: normalizedUsername }
  )

  if (availabilityError) throw availabilityError
  if (isAvailable === false) {
    throw new Error('Username is already taken')
  }

  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: getAuthRedirectTo('verified'),
      data: {
        username: normalizedUsername,
        invite_code: normalizedInviteCode,
      },
    },
  })

  if (error) throw error
  if (!data.user) {
    return { user: null, profile: null, session: null }
  }

  if (data.session) {
    const profile = await fetchUserProfileWithRetry(data.user.id, data.user.email || email)
    if (!profile) {
      throw new Error('Account created, but profile setup did not complete. Please try signing in again.')
    }

    return { user: data.user, profile, session: data.session }
  }

  return { user: data.user, profile: null, session: null }
}

export const resendVerificationEmail = async (email: string) => {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: getAuthRedirectTo('verified'),
    },
  })

  if (error) throw error
}

export const sendPasswordResetEmail = async (email: string) => {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: getAuthRedirectTo('reset-password'),
  })

  if (error) throw error
}

export const updatePasswordAfterRecovery = async (password: string) => {
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw error
}

export const signIn = async ({ email, password }: SignInData) => {
  let { data, error } = await supabase.auth.signInWithPassword({
    email,
    password
  })

  if (error && /refresh token|jwt|session|token/i.test(error.message || '')) {
    await supabase.auth.signOut().catch(() => undefined)
    const retry = await supabase.auth.signInWithPassword({
      email,
      password,
    })
    data = retry.data
    error = retry.error
  }

  if (error) throw error

  if (data.user) {
    try {
      await updateUserPresence()
    } catch {
      // The foreground heartbeat will retry; sign-in should not fail on presence.
    }
  }

  return data
}

export const signOut = async (expectedOwnerId?: string) => {
  const { data: { user } } = await supabase.auth.getUser()
  const owner = expectedOwnerId ?? user?.id
  if (expectedOwnerId && user && user.id !== expectedOwnerId) throw new Error('The active account changed.')

  if (user) {
    await supabase
      .from('user_presence')
      .update({
        status: 'offline',
        last_seen: null,
        current_channel: null,
        typing_in: null,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', user.id)
  }

  if (owner) {
    const { data, error } = await supabase.auth.getSession()
    if (error || (data.session && data.session.user.id !== owner)) throw new Error('The active account changed.')
    if (!data.session) return
  }
  const { error } = await supabase.auth.signOut()
  if (error) throw error
}

export const deleteCurrentAccount = async (expectedOwnerId: string) => {
  const deletion = await import('../../../../src/lib/accountDeletionClient')
  return deletion.deleteCurrentAccount(expectedOwnerId)
}

export const getCurrentUser = async (): Promise<AuthenticatedUser | null> => {
  try {
    const sessionValid = await ensureSession()
    if (!sessionValid) {
      return null
    }

    const workingClient = await getWorkingClient()
    const { data: { user }, error: authError } = await withTimeout<{
      data: { user: SupabaseAuthUser | null }
      error: any
    }>(
      workingClient.auth.getUser() as PromiseLike<{
        data: { user: SupabaseAuthUser | null }
        error: any
      }>,
      AUTH_USER_LOOKUP_TIMEOUT_MS,
      `Auth user lookup timeout after ${AUTH_USER_LOOKUP_TIMEOUT_MS}ms`
    )

    if (authError && authError.message?.includes('User from sub claim in JWT does not exist')) {
      await supabase.auth.signOut()
      return null
    }

    if (authError || !user) {
      return null
    }

    if (!user.email) {
      return null
    }

    return await fetchUserProfileWithRetry(user.id, user.email, workingClient)
  } catch {
    return null
  }
}

export const getUserProfile = async (userId: string): Promise<PublicUser | null> => {
  const { data, error } = await supabase
    .from('users')
    .select(PUBLIC_PROFILE_SELECT)
    .eq('id', userId)
    .maybeSingle()

  if (error) throw error
  return data
    ? pickPublicProfile(data as Record<string, unknown>) as unknown as PublicUser
    : null
}

export const updateUserProfile = async (updates: Partial<{
  display_name: string;
  status_message: string;
  color: string;
  status: 'online' | 'away' | 'busy' | 'offline';
  presence_visibility: 'tracked' | 'invisible';
  avatar_url: string;
  avatar_thumbnail_url: string | null;
  avatar_thumbnail_path: string | null;
  banner_url: string;
  banner_thumbnail_url: string | null;
  banner_thumbnail_path: string | null;
}>, edit?: ProfileEdit): Promise<AuthenticatedUser> => {
  const sessionValid = await ensureSession(true)
  if (!sessionValid) throw new Error('Not authenticated')

  const workingClient = await getWorkingClient()
  const { data: { user } } = await workingClient.auth.getUser()
  if (!user?.email) throw new Error('Not authenticated')
  ensureProfileOwner(edit, user.id)

  const { data, error } = await workingClient
    .from('users')
    .update(updates)
    .eq('id', user.id)
    .select(PUBLIC_PROFILE_SELECT)
    .single()

  if (error) throw error
  return {
    ...pickPublicProfile(data as unknown as Record<string, unknown>),
    email: user.email,
  } as unknown as AuthenticatedUser
}

export const uploadUserAvatar = async (file: File, edit?: ProfileEdit) => {
  validateUpload(file, AVATAR_UPLOAD_RULE)

  const sessionValid = await ensureSession(true)
  if (!sessionValid) throw new Error('Not authenticated')

  const workingClient = await getWorkingClient()
  const { data: { user } } = await workingClient.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  ensureProfileOwner(edit, user.id)

  const uploadFile = await optimizeImageFile(file, {
    maxWidth: 512,
    maxHeight: 512,
    minBytes: 80 * 1024,
    quality: 0.84,
    fileNamePrefix: 'avatar',
  })
  const contentType = validateUpload(uploadFile, AVATAR_UPLOAD_RULE)
  ensureProfileOwner(edit, user.id)
  const safeName = sanitizeUploadFileName(uploadFile.name, 'avatar')
  const filePath = `${user.id}/${crypto.randomUUID()}_${safeName}`
  const { error } = await workingClient.storage.from(AVATAR_BUCKET).upload(filePath, uploadFile, {
    upsert: false,
    contentType,
    cacheControl: '31536000',
  })
  if (error) throw error

  if (edit && !edit.current()) {
    // No profile write was attempted. Clean up only this newly created object.
    await workingClient.storage.from(AVATAR_BUCKET).remove([filePath]).catch(() => undefined)
    throw new Error('This upload is no longer current.')
  }
  const { data } = workingClient.storage.from(AVATAR_BUCKET).getPublicUrl(filePath)
  const asset = createStoredImageAsset(filePath, data.publicUrl, 'avatar')
  return updateUserProfile({
    avatar_url: asset.publicUrl,
    avatar_thumbnail_url: asset.thumbnailUrl,
    avatar_thumbnail_path: asset.thumbnailPath,
  }, edit ?? { ownerId: user.id, current: () => true })
}

export const uploadUserBanner = async (file: File, edit?: ProfileEdit) => {
  validateUpload(file, BANNER_UPLOAD_RULE)

  const sessionValid = await ensureSession(true)
  if (!sessionValid) throw new Error('Not authenticated')

  const workingClient = await getWorkingClient()
  const { data: { user } } = await workingClient.auth.getUser()
  if (!user) throw new Error('Not authenticated')
  ensureProfileOwner(edit, user.id)

  const uploadFile = await optimizeImageFile(file, {
    maxWidth: 1600,
    maxHeight: 900,
    quality: 0.82,
    fileNamePrefix: 'banner',
  })
  const contentType = validateUpload(uploadFile, BANNER_UPLOAD_RULE)
  ensureProfileOwner(edit, user.id)
  const safeName = sanitizeUploadFileName(uploadFile.name, 'banner')
  const filePath = `${user.id}/${crypto.randomUUID()}_${safeName}`
  const { error } = await workingClient.storage.from(BANNER_BUCKET).upload(filePath, uploadFile, {
    upsert: false,
    contentType,
    cacheControl: '31536000',
  })
  if (error) throw error

  if (edit && !edit.current()) {
    // No profile write was attempted. Clean up only this newly created object.
    await workingClient.storage.from(BANNER_BUCKET).remove([filePath]).catch(() => undefined)
    throw new Error('This upload is no longer current.')
  }
  const { data } = workingClient.storage.from(BANNER_BUCKET).getPublicUrl(filePath)
  const asset = createStoredImageAsset(filePath, data.publicUrl, 'banner')
  return updateUserProfile({
    banner_url: asset.publicUrl,
    banner_thumbnail_url: asset.thumbnailUrl,
    banner_thumbnail_path: asset.thumbnailPath,
  }, edit ?? { ownerId: user.id, current: () => true })
}
