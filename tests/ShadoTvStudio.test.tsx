import { fireEvent, render, screen } from '@testing-library/react'
import { ShadoTvStudio } from '../src/components/settings/ShadoTvStudio'
import * as studio from '../src/features/entertainment/shado-tv/api'

jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: () => null }))
jest.mock('../src/features/entertainment/shado-tv/api', () => ({
  fetchShadoTvAdminCatalog: jest.fn(),
  fetchShadoTvWatchAnalytics: jest.fn(),
  createShadoTvVideo: jest.fn(),
  createShadoTvContentItem: jest.fn(),
  updateShadoTvVideoDetails: jest.fn(),
  updateShadoTvContentItemDetails: jest.fn(),
  updateShadoTvVideoVisibility: jest.fn(),
  updateShadoTvChannelVisibility: jest.fn(),
  updateShadoTvContentItemVisibility: jest.fn(),
  updateShadoTvVideoArtwork: jest.fn(),
  uploadShadoTvVideoToBunny: jest.fn(),
  uploadShadoTvCaption: jest.fn(),
  deleteShadoTvCaption: jest.fn(),
  softDeleteShadoTvContentItem: jest.fn(),
  softDeleteShadoTvVideo: jest.fn(),
  restoreShadoTvContentItem: jest.fn(),
  restoreShadoTvVideo: jest.fn(),
  restoreShadoTvChannel: jest.fn(),
}))

const sampleCatalog = {
  channels: [{ id: 's1', name: 'Test series', visibilityStatus: 'published' }],
  videos: [{
    id: 'v1', title: 'Test episode', status: 'premiere', visibilityStatus: 'hidden',
    captionTracks: [{ id: 't1', label: 'English', languageCode: 'en' }],
  }],
  contentItems: [
    { id: 'c1', channelId: 's1', title: 'Cast member', section: 'cast', sortOrder: 10 },
    { id: 'u1', channelId: 's1', title: 'Studio news', section: 'updates', sortOrder: 10 },
  ],
}
const button = (name: string) => screen.getByRole('button', { name })
const change = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const upload = (label: string, file: File) => fireEvent.change(screen.getByLabelText(label), { target: { files: [file] } })
const actOn = async (name: string, message: string) => {
  fireEvent.click(button(name))
  expect(await screen.findByText(message)).toBeInTheDocument()
}
const load = async () => {
  render(<ShadoTvStudio />)
  await screen.findByDisplayValue('Test episode')
}

beforeEach(() => {
  jest.clearAllMocks()
  ;(studio.fetchShadoTvAdminCatalog as jest.Mock).mockResolvedValue(sampleCatalog)
  ;(studio.fetchShadoTvWatchAnalytics as jest.Mock).mockResolvedValue([{ videoId: 'v1', plays: 42 }])
})

test('edits an episode, its local schedule and visibility independently of the channel', async () => {
  await load()
  expect(button('Episodes')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByText('42')).toBeInTheDocument()
  change('Episode title', 'New title')
  change('Release state', 'released')
  change('Orientation', 'vertical')
  change('Premiere starts', '2026-12-16T18:00')
  await actOn('Save Episode', 'Episode details saved.')
  expect(studio.updateShadoTvVideoDetails).toHaveBeenCalledWith('v1', expect.objectContaining({
    title: 'New title', releaseStatus: 'released', orientation: 'vertical', premiereAt: '2026-12-16T18:00',
  }))
  await actOn('Hide series', 'Series visibility updated.')
  expect(studio.updateShadoTvChannelVisibility).toHaveBeenCalledWith('s1', 'hidden')
  await actOn('Publish', 'Episode visibility updated.')
  expect(studio.updateShadoTvVideoVisibility).toHaveBeenCalledWith('v1', 'published')
  await actOn('Add Episode', 'Episode draft created.')
  expect(studio.createShadoTvVideo).toHaveBeenCalledWith(expect.objectContaining({ channelId: 's1', visibilityStatus: 'hidden' }))
})

test('routes images, video and captions to their own mocked actions and rejects a wrong file type', async () => {
  await load()
  const image = new File(['image'], 'cover.jpg', { type: 'image/jpeg' })
  const video = new File(['video'], 'movie.mp4', { type: 'video/mp4' })
  const track = new File(['WEBVTT'], 'test.vtt', { type: 'text/vtt' })
  upload('Episode Video', image)
  expect(screen.getByRole('alert')).toHaveTextContent('Choose a video file.')
  expect(studio.uploadShadoTvVideoToBunny).not.toHaveBeenCalled()
  for (const [label, kind] of [['Cover', 'poster'], ['Thumbnail', 'thumbnail']]) {
    upload(label, image)
    await screen.findByText('Episode ' + label.toLowerCase() + ' updated.')
    expect(studio.updateShadoTvVideoArtwork).toHaveBeenCalledWith('v1', kind, image)
  }
  for (const kind of ['Episode', 'Trailer']) {
    upload(kind + ' Video', video)
    await screen.findByText(kind + ' video uploaded to Bunny and queued for processing.')
    expect(studio.uploadShadoTvVideoToBunny).toHaveBeenCalledWith('v1', kind.toLowerCase(), video, expect.any(Function))
  }
  change('Language', '')
  expect(screen.getByLabelText('Upload VTT')).toBeDisabled()
  change('Language', 'es')
  change('Track label', 'Spanish')
  upload('Upload VTT', track)
  await screen.findByText('Caption track uploaded and linked to playback.')
  expect(studio.uploadShadoTvCaption).toHaveBeenCalledWith('v1', track, { label: 'Spanish', languageCode: 'es' })
})

test('identifies the selected episode and language before deleting a caption track', async () => {
  await load()
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  try {
    fireEvent.click(button('Delete English captions'))
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('English (en) captions from “Test episode”'))
    expect(studio.deleteShadoTvCaption).not.toHaveBeenCalled()
    await actOn('Delete English captions', 'Caption track deleted.')
    expect(studio.deleteShadoTvCaption).toHaveBeenCalledTimes(1)
    expect(studio.deleteShadoTvCaption).toHaveBeenCalledWith('v1', expect.objectContaining({ id: 't1' }))
  } finally {
    confirm.mockRestore()
  }
})

test.each([['Cast', 'Cast member', 'c1'], ['Updates', 'Studio news', 'u1']])('keeps %s edits within their own section', async (tab, title, id) => {
  await load()
  fireEvent.click(button(tab))
  expect(button(tab)).toHaveAttribute('aria-pressed', 'true')
  expect(await screen.findByDisplayValue(title)).toBeInTheDocument()
  expect(screen.getByLabelText('Date label')).toHaveProperty('disabled', tab === 'Cast')
  change('Title', 'Changed title')
  await actOn('Save ' + tab, tab + ' item saved.')
  expect(studio.updateShadoTvContentItemDetails).toHaveBeenCalledWith(id, expect.objectContaining({ title: 'Changed title' }))
  await actOn('Publish', tab + ' visibility updated.')
  expect(studio.updateShadoTvContentItemVisibility).toHaveBeenCalledWith(id, 'published')
  await actOn('Add ' + tab, tab + ' draft created.')
  expect(studio.createShadoTvContentItem).toHaveBeenCalledWith(expect.objectContaining({ section: tab.toLowerCase(), visibilityStatus: 'hidden' }))
  await actOn('Delete', tab + ' item deleted.')
  expect(studio.softDeleteShadoTvContentItem).toHaveBeenCalledWith(id)
  expect(studio.updateShadoTvVideoDetails).not.toHaveBeenCalled()
})

test('disables editing deleted records and offers restore actions', async () => {
  const deleted = <T,>(row: T) => ({ ...row, deletedAt: '2026-12-01' })
  ;(studio.fetchShadoTvAdminCatalog as jest.Mock).mockResolvedValue({
    channels: sampleCatalog.channels.map(deleted),
    videos: sampleCatalog.videos.map(deleted),
    contentItems: sampleCatalog.contentItems.map(deleted),
  })
  await load()
  expect(button('Save Episode')).toBeDisabled()
  expect(screen.getByLabelText('Episode Video')).toBeDisabled()
  await actOn('Restore', 'Episode restored as hidden.')
  expect(studio.restoreShadoTvVideo).toHaveBeenCalledWith('v1')
  await actOn('Restore Series', 'Series channel restored.')
  expect(studio.restoreShadoTvChannel).toHaveBeenCalledWith('s1')
  fireEvent.click(button('Cast'))
  await actOn('Restore', 'Cast item restored as hidden.')
  expect(studio.restoreShadoTvContentItem).toHaveBeenCalledWith('c1')
})

test('a catalog failure supports retry before deleting a mocked episode', async () => {
  ;(studio.fetchShadoTvAdminCatalog as jest.Mock).mockRejectedValueOnce(new Error('Catalog unavailable'))
  render(<ShadoTvStudio />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Catalog unavailable')
  expect(button('Add Episode')).toBeDisabled()
  fireEvent.click(button('Try again'))
  await screen.findByDisplayValue('Test episode')
  await actOn('Delete', 'Episode deleted.')
  expect(studio.softDeleteShadoTvVideo).toHaveBeenCalledWith('v1')
})

test('holds publication until the visible draft is saved and keeps drafts across catalog changes', async () => {
  await load()
  change('Episode title', 'Still editing')
  expect(button('Publish')).toBeDisabled()
  fireEvent.click(button('Publish'))
  expect(studio.updateShadoTvVideoVisibility).not.toHaveBeenCalled()
  await actOn('Hide series', 'Series visibility updated.')
  expect(screen.getByLabelText('Episode title')).toHaveValue('Still editing')
  fireEvent.click(button('Cast'))
  await screen.findByDisplayValue('Cast member')
  change('Title', 'New name')
  expect(button('Publish')).toBeDisabled()
  fireEvent.click(button('Updates'))
  await screen.findByDisplayValue('Studio news')
  fireEvent.click(button('Cast'))
  await screen.findByDisplayValue('New name')
  fireEvent.click(button('Episodes'))
  expect(screen.getByLabelText('Episode title')).toHaveValue('Still editing')
})

test('a newer edit survives when an older save finishes', async () => {
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  jest.mocked(studio.updateShadoTvVideoDetails).mockReturnValueOnce(pending)
  await load()
  change('Episode title', 'Save me')
  fireEvent.click(button('Save Episode'))
  change('Episode title', 'Keep me')
  finish()
  await screen.findByText('Episode details saved.')
  expect(screen.getByLabelText('Episode title')).toHaveValue('Keep me')
  expect(button('Publish')).toBeDisabled()
})
