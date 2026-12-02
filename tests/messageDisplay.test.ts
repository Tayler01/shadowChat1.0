import { getImageMessageDisplaySrc } from '../src/components/chat/messageDisplay'

const original = 'https://example.supabase.co/storage/v1/object/public/chat-uploads/user/photo.jpg'
const transformed = 'https://example.supabase.co/storage/v1/render/image/public/chat-uploads/user/photo.jpg?width=480&height=854&quality=76&resize=contain'

test('serves the preview derived at send time as its stored object, without a second resize', () => {
  for (const extension of ['webp', 'png', 'jpg']) {
    const preview = `${original}.preview.${extension}`
    expect(getImageMessageDisplaySrc(original, preview)).toBe(preview)
    // A quote may only carry the thumbnail.
    expect(getImageMessageDisplaySrc(null, preview)).toBe(preview)
  }
})

test('recovers the stored preview from a persisted transform URL', () => {
  expect(getImageMessageDisplaySrc(
    original,
    'https://example.supabase.co/storage/v1/render/image/public/chat-uploads/user/photo.jpg.preview.webp?width=480&quality=76'
  )).toBe(`${original}.preview.webp`)
})

test('media without a derived preview still requests a compact feed image, never the bare original', () => {
  // Unsupported or already-small uploads store the original as their thumbnail.
  expect(getImageMessageDisplaySrc(original, original)).toBe(transformed)
  // Older messages have no thumbnail at all.
  expect(getImageMessageDisplaySrc(original, null)).toBe(transformed)
  expect(getImageMessageDisplaySrc(original)).toBe(transformed)
})

test('animated originals and missing media keep their safe fallbacks', () => {
  const gif = 'https://example.supabase.co/storage/v1/object/public/chat-uploads/user/party.gif'
  expect(getImageMessageDisplaySrc(gif, gif)).toBe(gif)
  expect(getImageMessageDisplaySrc(null, null)).toBe('')
})
