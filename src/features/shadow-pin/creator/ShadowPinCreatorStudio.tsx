import { useAuth } from '../../../hooks/useAuth'
import { fetchLinkPreview } from '../../../lib/linkPreview'
import type { ShadowPinImage } from '../types'
import { CreatePinComposer, type CreatePinSessionLiveness } from './CreatePinComposer'

export type ShadowPinCreatorStudioProps = {
  open: boolean
  initialCategoryId?: string
  initialMediaUrl?: string
  initialTitle?: string
  targetImage?: ShadowPinImage | null
  onClose: () => void
  onPublished: (image: ShadowPinImage, session: CreatePinSessionLiveness) => void | Promise<void>
}

// The single entry every creation path lazy-loads. It binds this edition's
// signed-in member and link-preview adapter to the shared Create Pin composer.
export function ShadowPinCreatorStudio(props: ShadowPinCreatorStudioProps) {
  const { user } = useAuth()
  return <CreatePinComposer {...props} userId={user?.id} fetchLinkPreview={fetchLinkPreview} />
}
