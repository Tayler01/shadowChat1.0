import type { LocalMessageOutboxEntry } from './localMessageOutbox'
import { enqueuePendingUploadCleanup, retryPendingUploadCleanup } from './pendingUploadCleanup'
import { parsePrivateMediaUrl } from './privateMediaUrls'
import { getWorkingClient, removeUnusedChatUploadAsset, type Message } from './supabase'

// Only a fresh upload handed to this exact send owns cleanup. A forwarded
// URL, GIF, or another member's attachment must never enter the delete queue.
export const reconcileGeneralUpload = async (entry: LocalMessageOutboxEntry, select: string) => {
  const { senderId, clientMessageId, fileUrl, uploadPath } = entry
  const target = fileUrl ? parsePrivateMediaUrl(fileUrl) : null
  if (!uploadPath || target?.bucket !== 'chat-uploads' || target.path !== uploadPath ||
    !uploadPath.startsWith(senderId + '/')) throw new Error('Upload ownership not confirmed')
  const client = await getWorkingClient()
  const receipt = await client.from('messages').select(select)
    .eq('user_id', senderId).eq('client_message_id', clientMessageId).maybeSingle()
  if (receipt.error) throw receipt.error
  if (receipt.data) return receipt.data as unknown as Message
  // Protect legacy inserts that did not persist a client ID.
  const reference = await client.from('messages').select(select)
    .eq('user_id', senderId).eq('file_url', fileUrl!).limit(1).maybeSingle()
  if (reference.error) throw reference.error
  return reference.data as unknown as Message | null
}

export function retireGeneralUpload(senderId: string, path: string, isCurrent: () => boolean) {
  enqueuePendingUploadCleanup(senderId, 'chat', path)
  void retryPendingUploadCleanup(senderId, 'chat', removeUnusedChatUploadAsset, isCurrent)
}
