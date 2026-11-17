import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { useEffect, useRef, useState } from 'react'
import { ShadowPinImmersiveViewer } from '../src/features/shadow-pin/components/ShadowPinImmersiveViewer'
import type { ShadowPinImage } from '../src/features/shadow-pin/types'

jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({
    shouldAutoplayMedia: true,
    isReducedMotion: false,
  }),
}))

const image = (id: string, createdAt: string, provider: ShadowPinImage['provider'] = 'shadow_pin_storage'): ShadowPinImage => ({
  id,
  category_id: 'category-1',
  creator_id: 'creator-1',
  title: `Pin ${id}`,
  description: `Description ${id}`,
  image_url: `https://example.test/${id}.jpg`,
  image_path: `${id}.jpg`,
  medium_url: `https://example.test/${id}-medium.jpg`,
  media_type: provider === 'shadow_pin_storage' ? 'image' : 'external_video',
  provider,
  heart_count: id === 'two' ? 4 : 0,
  comment_count: 2,
  viewer_has_hearted: id === 'two',
  created_at: createdAt,
  updated_at: createdAt,
  creator: {
    id: 'creator-1',
    display_name: 'Pin Creator',
    username: 'pin_creator',
    status: 'online',
    status_message: '',
    color: '#d7aa46',
    last_active: createdAt,
    created_at: createdAt,
    updated_at: createdAt,
  },
})

const images = [
  image('one', '2026-07-11T12:00:00.000Z'),
  image('two', '2026-07-11T11:00:00.000Z'),
  image('three', '2026-07-11T10:00:00.000Z'),
]

const createViewerProps = (overrides: Record<string, unknown> = {}) => ({
    images,
    activeImageId: 'two',
    categoryTitle: 'Night Drive',
    hasMore: false,
    loadingMore: false,
    commentsOpen: false,
    canManageImage: () => false,
    getPosterUrl: (pin: ShadowPinImage) => pin.medium_url || pin.image_url,
    getTransitionUrl: (pin: ShadowPinImage) => pin.image_url,
    getSourceUrl: (pin: ShadowPinImage) => pin.source_url || null,
    getProviderLabel: (pin: ShadowPinImage) => pin.provider === 'youtube' ? 'YouTube' : 'External provider',
    requiresExternalConsent: () => false,
    renderActiveMedia: (pin: ShadowPinImage) => <div data-testid="active-media">{pin.title}</div>,
    onActiveImageChange: jest.fn(),
    onLoadMore: jest.fn(),
    onSettled: jest.fn(),
    onHeart: jest.fn(),
    onComments: jest.fn(),
    onShare: jest.fn(),
    onEdit: jest.fn(),
    onDelete: jest.fn(),
    onClose: jest.fn(),
    ...overrides,
  })

const renderViewer = (overrides: Record<string, unknown> = {}) => {
  const props = createViewerProps(overrides)
  const view = render(<ShadowPinImmersiveViewer {...props} />)
  return {
    ...props,
    rerenderViewer: (next: Record<string, unknown>) => view.rerender(
      <ShadowPinImmersiveViewer {...props} {...next} />
    ),
  }
}

beforeEach(() => {
  jest.useRealTimers()
})

test('Theater is a focus-managed dialog with 48px controls and one active media mount', () => {
  const props = renderViewer()
  const dialog = screen.getByRole('dialog', { name: 'Pin two' })

  expect(dialog).toHaveAttribute('aria-modal', 'true')
  expect(screen.getByTestId('active-media')).toHaveTextContent('Pin two')
  expect(screen.getByLabelText('Close ShadowPin Theater')).toHaveClass('h-12', 'w-12')
  expect(screen.getByLabelText('Previous Pin')).toHaveClass('h-12', 'w-12')
  expect(screen.getByLabelText('Next Pin')).toHaveClass('h-12', 'w-12')
  expect(screen.getByLabelText('Previous Pin')).not.toHaveClass('border', 'bg-black/55')
  expect(props.onSettled).toHaveBeenCalledWith(expect.objectContaining({ id: 'two' }))
  expect(screen.getByLabelText('Pin 2 of 3')).toBeInTheDocument()
})

test('owners and operators can delete a Pin directly from Theater controls', () => {
  const onDelete = jest.fn()
  renderViewer({
    canManageImage: () => true,
    onDelete,
  })

  fireEvent.click(screen.getByRole('button', { name: 'Delete Pin two' }))
  expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'two' }))
})

test('all swipe slides share one stable full-opacity media stage and exact destination source', () => {
  const props = renderViewer()
  const activeSlide = screen.getByTestId('shadow-pin-theater-active-slide')
  const previousSlide = screen.getByTestId('shadow-pin-theater-previous-slide')
  const nextSlide = screen.getByTestId('shadow-pin-theater-next-slide')

  expect(screen.getByTestId('shadow-pin-theater-media-stage')).toHaveClass('top-20', 'bottom-36', 'md:bottom-28')
  expect(previousSlide).toHaveClass('absolute', 'inset-0', 'h-full', 'w-full', 'object-contain')
  expect(nextSlide).toHaveClass('absolute', 'inset-0', 'h-full', 'w-full', 'object-contain')
  expect(nextSlide).not.toHaveClass('opacity-45')
  expect(nextSlide).toHaveAttribute('src', 'https://example.test/three.jpg')
  expect(previousSlide.style.transition).toBe(activeSlide.style.transition)
  expect(nextSlide.style.transition).toBe(activeSlide.style.transition)
  expect(activeSlide.style.transition).toBe('none')

  fireEvent.click(screen.getByLabelText('Next Pin'))
  expect(activeSlide.style.transition).toContain('220ms')
  fireEvent.transitionEnd(activeSlide, { propertyName: 'transform' })
  props.rerenderViewer({ activeImageId: 'three' })

  expect(screen.getByTestId('shadow-pin-theater-active-slide')).toHaveStyle({ transform: 'translate3d(0px, 0, 0)' })
  expect(screen.getByTestId('shadow-pin-theater-active-slide').style.transition).toBe('none')
})

test('controlled navigation rebases the destination without a reverse transition or old-frame flash', () => {
  const onActiveImageChange = jest.fn()
  const props = createViewerProps()

  function ControlledViewer() {
    const [activeImageId, setActiveImageId] = useState('two')
    return (
      <ShadowPinImmersiveViewer
        {...props}
        activeImageId={activeImageId}
        onActiveImageChange={(nextImage, meta) => {
          onActiveImageChange(nextImage, meta)
          setActiveImageId(nextImage.id)
        }}
      />
    )
  }

  render(<ControlledViewer />)
  const activeSlide = screen.getByTestId('shadow-pin-theater-active-slide')

  fireEvent.click(screen.getByLabelText('Next Pin'))
  expect(activeSlide.style.transition).toContain('220ms')
  fireEvent.transitionEnd(activeSlide, { propertyName: 'transform' })

  expect(onActiveImageChange).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'three' }),
    { direction: 1, reason: 'button' }
  )
  expect(screen.getByTestId('active-media')).toHaveTextContent('Pin three')
  expect(screen.getByTestId('shadow-pin-theater-active-slide')).toHaveStyle({ transform: 'translate3d(0px, 0, 0)' })
  expect(screen.getByTestId('shadow-pin-theater-active-slide').style.transition).toBe('none')
  expect(screen.getByTestId('shadow-pin-theater-handoff-slide')).toHaveAttribute(
    'src',
    'https://example.test/three.jpg'
  )
  expect(screen.queryByText('Pin two')).not.toBeInTheDocument()
})

test('buttons and keyboard navigate without mounting adjacent video players', () => {
  jest.useFakeTimers()
  const props = renderViewer()

  fireEvent.click(screen.getByLabelText('Next Pin'))
  const mediaRail = screen.getByTestId('active-media').parentElement?.parentElement
  expect(mediaRail).toBeTruthy()
  fireEvent.transitionEnd(mediaRail!, { propertyName: 'transform' })
  expect(props.onActiveImageChange).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'three' }),
    { direction: 1, reason: 'button' }
  )

  props.rerenderViewer({ activeImageId: 'three' })
  act(() => jest.advanceTimersByTime(40))
  props.onActiveImageChange.mockClear()
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'ArrowLeft' })
  fireEvent.transitionEnd(screen.getByTestId('shadow-pin-theater-active-slide'), { propertyName: 'transform' })
  expect(props.onActiveImageChange).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'two' }),
    { direction: -1, reason: 'keyboard' }
  )
})

test('Theater exposes heart, comments, share, and details without gestures', () => {
  const props = renderViewer()
  const dialog = screen.getByRole('dialog')

  fireEvent.click(within(dialog).getByRole('button', { name: /remove heart from pin two, 4 hearts/i }))
  fireEvent.click(within(dialog).getByRole('button', { name: /2 comments/i }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Share' }))
  fireEvent.click(within(dialog).getByRole('button', { name: 'Details' }))

  expect(props.onHeart).toHaveBeenCalledWith(expect.objectContaining({ id: 'two' }))
  expect(props.onComments).toHaveBeenCalledWith(expect.objectContaining({ id: 'two' }))
  expect(props.onShare).toHaveBeenCalledWith(expect.objectContaining({ id: 'two' }))
  expect(screen.getByText('Description two')).toBeInTheDocument()
})

test('third-party interactive media waits for session consent', () => {
  const youtube = image('youtube', '2026-07-11T12:00:00.000Z', 'youtube')
  const renderActiveMedia = jest.fn(() => <iframe title="YouTube player" />)
  renderViewer({
    images: [youtube],
    activeImageId: youtube.id,
    requiresExternalConsent: () => true,
    renderActiveMedia,
  })

  expect(renderActiveMedia).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: 'Load from YouTube?' })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Load YouTube' }))
  expect(renderActiveMedia).toHaveBeenCalledWith(youtube, expect.objectContaining({ muted: true }))
  expect(screen.getByTitle('YouTube player')).toBeInTheDocument()
})

test('near-tail viewing requests one bounded next page', async () => {
  const onLoadMore = jest.fn().mockResolvedValue(undefined)
  renderViewer({ hasMore: true, onLoadMore })

  await act(async () => {
    await Promise.resolve()
  })
  expect(onLoadMore).toHaveBeenCalledTimes(1)
})

test('interactive media keeps native arrow-key behavior', () => {
  const props = renderViewer({
    renderActiveMedia: () => <video aria-label="Current Pin video" controls />,
  })

  fireEvent.keyDown(screen.getByLabelText('Current Pin video'), { key: 'ArrowRight' })
  expect(props.onActiveImageChange).not.toHaveBeenCalled()
})

test('comments become the only modal layer and unmount active media', () => {
  const props = renderViewer()
  expect(screen.getByTestId('active-media')).toBeInTheDocument()

  props.rerenderViewer({ commentsOpen: true })

  const theater = screen.getByTestId('shadow-pin-theater')
  expect(theater).toHaveAttribute('aria-hidden', 'true')
  expect(theater.inert).toBe(true)
  expect(screen.queryByTestId('active-media')).not.toBeInTheDocument()
  // The sheet's close control is the only visible one; Theater chrome is hidden by this marker.
  expect(theater).toHaveAttribute('data-comments-open', 'true')
  expect(within(theater).getByLabelText('Close ShadowPin Theater', { selector: 'button' }).closest('.sp-theater-chrome')).not.toBeNull()

  props.rerenderViewer({ commentsOpen: false })
  expect(theater).not.toHaveAttribute('data-comments-open')
})

function AudioOwningMedia({ owns, onOwnedChange }: { owns: boolean; onOwnedChange: (owned: boolean) => void }) {
  const onOwnedChangeRef = useRef(onOwnedChange)
  onOwnedChangeRef.current = onOwnedChange
  useEffect(() => {
    onOwnedChangeRef.current(owns)
    return () => onOwnedChangeRef.current(false)
  }, [owns])
  return <div data-testid="active-media" />
}

test('Theater shows one mute control: its own for provider video, none while native media owns audio', () => {
  const videoImages = [image('clip', '2026-07-11T12:00:00.000Z', 'bunny_stream'), images[1]]
  const renderMedia = (owns: boolean) => (
    _pin: ShadowPinImage,
    controls: { onAudioControlOwnedChange: (owned: boolean) => void }
  ) => <AudioOwningMedia owns={owns} onOwnedChange={controls.onAudioControlOwnedChange} />
  const props = renderViewer({ images: videoImages, activeImageId: 'clip', renderActiveMedia: renderMedia(false) })

  expect(screen.getByLabelText('Unmute viewer media')).toBeInTheDocument()

  props.rerenderViewer({ renderActiveMedia: renderMedia(true) })
  expect(screen.queryByLabelText('Unmute viewer media')).not.toBeInTheDocument()

  // A control or playback failure hands audio back, and Theater's mute returns.
  props.rerenderViewer({ renderActiveMedia: renderMedia(false) })
  expect(screen.getByLabelText('Unmute viewer media')).toBeInTheDocument()
})

test('replacing the active Pin releases the previous Pin’s audio ownership without stealing the new one’s', () => {
  const videoImages = [
    image('clip', '2026-07-11T12:00:00.000Z', 'bunny_stream'),
    image('reel', '2026-07-11T11:00:00.000Z', 'bunny_stream'),
  ]
  const renderMedia = (owningIds: string[]) => (
    pin: ShadowPinImage,
    controls: { onAudioControlOwnedChange: (owned: boolean) => void }
  ) => <AudioOwningMedia owns={owningIds.includes(pin.id)} onOwnedChange={controls.onAudioControlOwnedChange} />
  const props = renderViewer({ images: videoImages, activeImageId: 'clip', renderActiveMedia: renderMedia(['clip']) })

  expect(screen.queryByLabelText('Unmute viewer media')).not.toBeInTheDocument()

  // The next Pin plays through a provider iframe: the old owner's release must bring Theater's mute back.
  props.rerenderViewer({ activeImageId: 'reel', renderActiveMedia: renderMedia(['clip']) })
  expect(screen.getAllByLabelText('Unmute viewer media')).toHaveLength(1)

  // Going back to a Pin that owns its mute hides Theater's again.
  props.rerenderViewer({ activeImageId: 'clip', renderActiveMedia: renderMedia(['clip']) })
  expect(screen.queryByLabelText('Unmute viewer media')).not.toBeInTheDocument()

  // Both own: the outgoing Pin's late release cannot clear the incoming Pin's ownership.
  props.rerenderViewer({ activeImageId: 'reel', renderActiveMedia: renderMedia(['clip', 'reel']) })
  expect(screen.queryByLabelText('Unmute viewer media')).not.toBeInTheDocument()
})

const setFullscreenElement = (element: Element | null) => {
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: element })
}

const pressEscape = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })

describe('Escape with fullscreen video', () => {
  const exitFullscreen = jest.fn()

  beforeEach(() => {
    exitFullscreen.mockReset()
    Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreen })
  })

  afterEach(() => {
    delete (document as { fullscreenElement?: unknown }).fullscreenElement
    delete (document as { exitFullscreen?: unknown }).exitFullscreen
    jest.restoreAllMocks()
  })

  test('first leaves this Theater’s fullscreen and only the next Escape closes Theater', () => {
    const props = renderViewer({
      renderActiveMedia: () => <div data-testid="video-shell"><video aria-label="Current Pin video" /></div>,
    })

    setFullscreenElement(screen.getByTestId('video-shell'))
    fireEvent(document, new Event('fullscreenchange'))
    pressEscape()
    expect(exitFullscreen).toHaveBeenCalledTimes(1)
    expect(props.onClose).not.toHaveBeenCalled()
    expect(screen.getByTestId('shadow-pin-theater')).toBeInTheDocument()

    const now = jest.spyOn(performance, 'now')
    now.mockReturnValue(10_000)
    setFullscreenElement(null)
    fireEvent(document, new Event('fullscreenchange'))
    // A browser that already left fullscreen can still deliver the same key press.
    now.mockReturnValue(10_100)
    pressEscape()
    expect(props.onClose).not.toHaveBeenCalled()

    now.mockReturnValue(11_000)
    pressEscape()
    expect(props.onClose).toHaveBeenCalledTimes(1)
    expect(exitFullscreen).toHaveBeenCalledTimes(1)
  })

  test('leaves the system video player through the WebKit path without closing Theater', () => {
    const props = renderViewer({
      renderActiveMedia: () => <video aria-label="Current Pin video" />,
    })
    const video = screen.getByLabelText('Current Pin video') as HTMLVideoElement & {
      webkitDisplayingFullscreen?: boolean
      webkitExitFullscreen?: () => void
    }
    video.webkitExitFullscreen = jest.fn()
    video.webkitDisplayingFullscreen = true

    pressEscape()
    expect(video.webkitExitFullscreen).toHaveBeenCalledTimes(1)
    expect(props.onClose).not.toHaveBeenCalled()

    video.webkitDisplayingFullscreen = false
    pressEscape()
    expect(props.onClose).toHaveBeenCalledTimes(1)
  })

  test('still closes Theater when something outside it is fullscreen', () => {
    const outsider = document.createElement('div')
    document.body.appendChild(outsider)
    const props = renderViewer()

    try {
      setFullscreenElement(outsider)
      fireEvent(document, new Event('fullscreenchange'))
      pressEscape()

      expect(exitFullscreen).not.toHaveBeenCalled()
      expect(props.onClose).toHaveBeenCalledTimes(1)
    } finally {
      outsider.remove()
    }
  })

  test('removes its fullscreen listeners with Theater', () => {
    const removeListener = jest.spyOn(document, 'removeEventListener')
    const view = render(<ShadowPinImmersiveViewer {...createViewerProps()} />)

    view.unmount()

    expect(removeListener.mock.calls.map(call => call[0])).toEqual(
      expect.arrayContaining(['fullscreenchange', 'webkitfullscreenchange', 'webkitendfullscreen'])
    )
  })
})

test('owners keep every Theater action in one wrapping group instead of a fixed column count', () => {
  renderViewer({ canManageImage: () => true })
  const actions = screen.getByTestId('shadow-pin-theater-actions')

  expect(actions).toHaveClass('sp-theater-actions')
  expect(actions.className).not.toMatch(/grid-cols-/)
  expect(within(actions).getAllByRole('button')).toHaveLength(6)
  ;[
    'Remove heart from Pin two, 4 hearts',
    '2 comments. Open comments.',
    'Share',
    'Details',
    'Edit',
    'Delete Pin two',
  ].forEach(name => {
    expect(within(actions).getByRole('button', { name })).toBeVisible()
  })
  within(actions).getAllByRole('button').forEach(button => {
    expect(button.className).toMatch(/sp-theater-action|sp-heart--action/)
  })
})

test('the Theater heart is an outline until hearted and reports the tap without changing state itself', () => {
  const props = renderViewer({ activeImageId: 'one' })
  const heart = screen.getByRole('button', { name: 'Heart Pin one, 0 hearts' })

  expect(heart).toHaveAttribute('aria-pressed', 'false')
  expect(heart).toHaveAttribute('data-hearted', 'false')
  fireEvent.click(heart)

  expect(props.onHeart).toHaveBeenCalledWith(images[0])
  expect(heart).toHaveAttribute('aria-pressed', 'false')

  props.rerenderViewer({ activeImageId: 'two' })
  expect(screen.getByRole('button', { name: 'Remove heart from Pin two, 4 hearts' })).toHaveAttribute('data-hearted', 'true')
})

test('collapsed details do not leave the source link in the tab order', () => {
  const sourcedImages = images.map(pin => pin.id === 'two'
    ? { ...pin, source_url: 'https://example.test/source' }
    : pin)
  renderViewer({ images: sourcedImages })

  expect(screen.queryByRole('link', { name: /open source/i })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Details' }))
  expect(screen.getByRole('link', { name: /open source/i })).toBeInTheDocument()
})

test.each([false, true])('explicit source links use the main document in native=%s', native => {
  const previous = window.__SHADOWCHAT_NATIVE_APP__
  window.__SHADOWCHAT_NATIVE_APP__ = native
  try {
    renderViewer({ images: images.map(pin => ({ ...pin, source_url: 'https://www.youtube.com/shorts/abc' })) })
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    expect(screen.getByRole('link', { name: /open source/i })).toHaveAttribute('href', 'https://www.youtube.com/shorts/abc')
    expect(screen.getByRole('link', { name: /open source/i })).toHaveAttribute('target', native ? '_self' : '_blank')
  } finally {
    window.__SHADOWCHAT_NATIVE_APP__ = previous
  }
})

test('a second pointer cancels a pending page swipe before pinch zoom begins', () => {
  jest.useFakeTimers()
  const props = renderViewer()
  const surface = screen.getByTestId('shadow-pin-theater').firstElementChild as HTMLElement
  const pointer = (type: string, pointerId: number, isPrimary: boolean, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 300 })
    Object.defineProperties(event, {
      pointerId: { value: pointerId },
      isPrimary: { value: isPrimary },
      button: { value: 0 },
    })
    fireEvent(surface, event)
  }

  pointer('pointerdown', 1, true, 300)
  pointer('pointerdown', 2, false, 340)
  pointer('pointermove', 1, true, 120)
  pointer('pointerup', 1, true, 120)
  act(() => jest.advanceTimersByTime(220))

  expect(props.onActiveImageChange).not.toHaveBeenCalled()
})

test('pointer cancellation returns to center and never commits navigation', () => {
  jest.useFakeTimers()
  const props = renderViewer()
  const surface = screen.getByTestId('shadow-pin-theater').firstElementChild as HTMLElement
  const pointer = (type: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 300 })
    Object.defineProperties(event, {
      pointerId: { value: 7 },
      isPrimary: { value: true },
      button: { value: 0 },
    })
    fireEvent(surface, event)
  }

  pointer('pointerdown', 300)
  pointer('pointermove', 180)
  pointer('pointercancel', 180)

  const activeSlide = screen.getByTestId('shadow-pin-theater-active-slide')
  expect(activeSlide.style.transition).toContain('220ms')
  fireEvent.transitionEnd(activeSlide, { propertyName: 'transform' })

  expect(activeSlide).toHaveStyle({ transform: 'translate3d(0px, 0, 0)' })
  expect(activeSlide.style.transition).toBe('none')
  expect(props.onActiveImageChange).not.toHaveBeenCalled()
})

test('queues a rapid follow-up swipe instead of dropping it during the first settle', () => {
  jest.useFakeTimers()
  const rapidImages = [
    ...images,
    image('four', '2026-07-11T09:00:00.000Z'),
    image('five', '2026-07-11T08:00:00.000Z'),
  ]
  const onActiveImageChange = jest.fn()
  const props = createViewerProps({ images: rapidImages })

  function ControlledViewer() {
    const [activeImageId, setActiveImageId] = useState('two')
    return (
      <ShadowPinImmersiveViewer
        {...props}
        images={rapidImages}
        activeImageId={activeImageId}
        onActiveImageChange={(nextImage, meta) => {
          onActiveImageChange(nextImage, meta)
          setActiveImageId(nextImage.id)
        }}
      />
    )
  }

  render(<ControlledViewer />)
  const surface = screen.getByTestId('shadow-pin-theater').firstElementChild as HTMLElement
  const swipeNext = (pointerId: number) => {
    for (const [type, clientX] of [['pointerdown', 320], ['pointermove', 80], ['pointerup', 80]] as const) {
      const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 300 })
      Object.defineProperties(event, {
        pointerId: { value: pointerId },
        isPrimary: { value: true },
        button: { value: 0 },
      })
      fireEvent(surface, event)
    }
  }

  swipeNext(1)
  swipeNext(2)
  expect(onActiveImageChange).not.toHaveBeenCalled()

  fireEvent.transitionEnd(screen.getByTestId('shadow-pin-theater-active-slide'), { propertyName: 'transform' })
  expect(onActiveImageChange).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ id: 'three' }),
    { direction: 1, reason: 'swipe' }
  )

  act(() => jest.advanceTimersByTime(50))
  expect(screen.getByTestId('shadow-pin-theater-active-slide').style.transition).toContain('220ms')
  fireEvent.transitionEnd(screen.getByTestId('shadow-pin-theater-active-slide'), { propertyName: 'transform' })
  expect(onActiveImageChange).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ id: 'four' }),
    { direction: 1, reason: 'swipe' }
  )
})


describe('Theater restores the original Pin opener after grid replacement', () => {
  let grid: HTMLDivElement

  beforeEach(() => {
    jest.useFakeTimers()
    grid = document.createElement('div')
    document.body.append(grid)
  })

  afterEach(() => {
    grid.remove()
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  const opener = (id: string, hidden = false) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.shadowPinMediaOpener = 'true'
    button.dataset.shadowPinMediaId = id
    button.hidden = hidden
    grid.append(button)
    // jsdom has no layout; eligibility still checks real hidden/inert semantics.
    jest.spyOn(button, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    return button
  }

  const flushFrames = () => act(() => jest.runOnlyPendingTimers())

  test('keeps a connected meaningful origin and prevents a scroll jump', () => {
    const origin = opener('two')
    origin.focus()
    const focus = jest.spyOn(origin, 'focus')
    const view = render(<ShadowPinImmersiveViewer {...createViewerProps()} />)
    flushFrames()
    expect(screen.getByLabelText('Close ShadowPin Theater')).toHaveFocus()
    view.unmount()
    flushFrames()
    expect(origin).toHaveFocus()
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
  })

  test('resolves a recreated opener at the restoration frame instead of focusing BODY', () => {
    const origin = opener('two')
    origin.focus()
    const view = render(<ShadowPinImmersiveViewer {...createViewerProps()} />)
    flushFrames()
    origin.remove()
    view.unmount()
    // The closing grid can replace its button after cleanup and before paint.
    const replacement = opener('two')
    const focus = jest.spyOn(replacement, 'focus')
    flushFrames()
    expect(replacement).toHaveFocus()
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true })
  })

  test.each(['disabled', 'hidden', 'inert'] as const)('falls through a connected %s origin to its usable replacement', state => {
    const origin = opener('two')
    origin.focus()
    const view = render(<ShadowPinImmersiveViewer {...createViewerProps()} />)
    flushFrames()
    if (state === 'disabled') origin.disabled = true
    else origin.setAttribute(state, '')
    const replacement = opener('two')
    view.unmount()
    flushFrames()
    expect(replacement).toHaveFocus()
    expect(origin).not.toHaveFocus()
  })

  test('does not take focus from a successor modal when the old Theater unmounts', () => {
    const origin = opener('two')
    origin.focus()
    const view = render(<ShadowPinImmersiveViewer {...createViewerProps()} />)
    flushFrames()
    const successor = document.createElement('div')
    successor.setAttribute('role', 'dialog')
    successor.setAttribute('aria-modal', 'true')
    jest.spyOn(successor, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    const nextControl = document.createElement('button')
    successor.append(nextControl)
    grid.append(successor)
    nextControl.focus()
    view.unmount()
    flushFrames()
    expect(nextControl).toHaveFocus()
    expect(origin).not.toHaveFocus()
  })

  test('a BODY origin also resolves the current opener', () => {
    expect(document.activeElement).toBe(document.body)
    const replacement = opener('two')
    const view = render(<ShadowPinImmersiveViewer {...createViewerProps()} />)
    flushFrames()
    view.unmount()
    flushFrames()
    expect(replacement).toHaveFocus()
  })

  test('does not focus unrelated, hidden, inert or disabled replacement candidates', () => {
    const origin = opener('two')
    origin.focus()
    const view = render(<ShadowPinImmersiveViewer {...createViewerProps()} />)
    flushFrames()
    origin.remove()
    const unrelated = opener('one')
    const hidden = opener('two', true)
    const inert = opener('two')
    inert.setAttribute('inert', '')
    const disabled = opener('two')
    disabled.disabled = true
    const candidates = [unrelated, hidden, inert, disabled].map(button => jest.spyOn(button, 'focus'))
    view.unmount()
    flushFrames()
    expect(document.activeElement).toBe(document.body)
    candidates.forEach(focus => expect(focus).not.toHaveBeenCalled())
  })

  test('returns to the initially opened Pin after navigating to another Pin', () => {
    const origin = opener('two')
    origin.focus()
    const props = createViewerProps()
    const view = render(<ShadowPinImmersiveViewer {...props} />)
    flushFrames()
    origin.remove()
    const lastViewed = opener('three')
    const originalPin = opener('two')
    view.rerender(<ShadowPinImmersiveViewer {...props} activeImageId="three" />)
    view.unmount()
    flushFrames()
    expect(originalPin).toHaveFocus()
    expect(lastViewed).not.toHaveFocus()
  })
})
