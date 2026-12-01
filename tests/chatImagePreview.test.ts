import { uploadChatImageWithPreview, getChatUploadCleanupPaths } from '../src/lib/chatImagePreview'
import { optimizeImageFile } from '../src/lib/imageOptimization'
import { readPendingUploadCleanup } from '../src/lib/pendingUploadCleanup'

jest.mock('../src/lib/imageOptimization', () => ({ optimizeImageFile: jest.fn() }))
const optimize = jest.mocked(optimizeImageFile)
const original = new File(['large original'], 'photo.jpg', { type: 'image/jpeg' })
const preview = new File(['small'], 'preview.webp', { type: 'image/webp' })
const setup = () => ({ file: original, path: 'owner/photo.jpg', ownerId: 'owner',
  uploadOriginal: jest.fn(async () => {}), uploadPreview: jest.fn(async () => {}),
  remove: jest.fn(async () => {}), publicUrl: (path: string) => `https://example.test/${path}` })

beforeEach(() => { localStorage.clear(); jest.clearAllMocks(); optimize.mockResolvedValue(preview) })

it('stores a separate bounded preview and returns both durable paths', async () => {
  const options = setup()
  const result = await uploadChatImageWithPreview(options)
  expect(optimize).toHaveBeenCalledWith(original, expect.objectContaining({ maxWidth: 480, maxHeight: 854, minBytes: 0 }))
  expect(options.uploadPreview).toHaveBeenCalledWith('owner/photo.jpg.preview.webp', preview)
  expect(result).toMatchObject({ path: 'owner/photo.jpg', thumbnailPath: 'owner/photo.jpg.preview.webp',
    thumbnailUrl: 'https://example.test/owner/photo.jpg.preview.webp' })
  expect(options.remove).not.toHaveBeenCalled()
})

it('keeps unsupported or already small originals without uploading a duplicate', async () => {
  optimize.mockResolvedValue(original)
  const options = setup()
  expect(await uploadChatImageWithPreview(options)).toMatchObject({ thumbnailPath: null,
    thumbnailUrl: 'https://example.test/owner/photo.jpg' })
  expect(options.uploadPreview).not.toHaveBeenCalled()
})

it('removes original and either preview type if preview upload fails before any send', async () => {
  const options = setup()
  options.uploadPreview.mockRejectedValue(new Error('connection failed'))
  await expect(uploadChatImageWithPreview(options)).rejects.toThrow('connection failed')
  expect(options.remove).toHaveBeenCalledWith(getChatUploadCleanupPaths(options.path))
})

it('retains failed cleanup in the existing account-scoped retry queue', async () => {
  const options = setup()
  options.uploadPreview.mockRejectedValue(new Error('offline'))
  options.remove.mockRejectedValue(new Error('offline'))
  await expect(uploadChatImageWithPreview(options)).rejects.toThrow('offline')
  expect(readPendingUploadCleanup('owner', 'chat')).toEqual(['owner/photo.jpg'])
  expect(readPendingUploadCleanup('other-owner', 'chat')).toEqual([])
})

it('creates no remote objects when already aborted', async () => {
  const options = setup(), controller = new AbortController()
  controller.abort()
  await expect(uploadChatImageWithPreview({ ...options, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  expect(options.uploadOriginal).not.toHaveBeenCalled()
  expect(options.remove).not.toHaveBeenCalled()
})

it('cleans an upload canceled after its original completed', async () => {
  const options = setup(), controller = new AbortController()
  options.uploadOriginal.mockImplementation(async () => { controller.abort() })
  await expect(uploadChatImageWithPreview({ ...options, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  expect(options.remove).toHaveBeenCalledWith(getChatUploadCleanupPaths(options.path))
  expect(options.uploadPreview).not.toHaveBeenCalled()
})
