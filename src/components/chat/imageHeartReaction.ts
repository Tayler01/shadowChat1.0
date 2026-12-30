const EMOJI_HEART = '\u2764\uFE0F'
const TEXT_HEART = '\u2764'

export function isImageHeart(emoji: string) {
  return emoji === EMOJI_HEART || emoji === TEXT_HEART
}

type Reactions = Record<string, { count: number; users: string[] }>

export function getImageHeartReaction(reactions: Reactions | null | undefined, userId?: string | null) {
  const emoji = reactions?.[EMOJI_HEART]
  const text = reactions?.[TEXT_HEART]
  // Most messages have no heart or use a single spelling. Keep that hot path
  // allocation-free apart from the returned summary.
  if (!emoji || !text) {
    const existing = emoji ?? text
    return {
      key: text ? TEXT_HEART : EMOJI_HEART,
      count: existing?.count ?? 0,
      hearted: Boolean(userId && existing?.users?.includes(userId)),
    }
  }

  const emojiUsers = new Set(emoji.users)
  const textUsers = new Set(text.users)
  const overlap = Array.from(textUsers).filter(id => emojiUsers.has(id)).length
  const hasEmoji = Boolean(userId && emojiUsers.has(userId))
  const hasText = Boolean(userId && textUsers.has(userId))
  return {
    key: hasText && !hasEmoji ? TEXT_HEART : EMOJI_HEART,
    count: Math.max(0, emoji.count + text.count - overlap),
    hearted: hasEmoji || hasText,
  }
}
