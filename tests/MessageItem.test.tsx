import { setNativeHapticPreferences } from '../src/lib/nativeHaptics'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import React from 'react'
import { MessageItem } from '../src/components/chat/MessageItem'
import type { Message } from '../src/lib/supabase'
import { useToneAnalysisEnabled } from '../src/hooks/useToneAnalysisEnabled'

let mockAuthState = {
  user: { id: 'u1' },
  profile: { id: 'u1', admin_role: null as 'admin' | 'sub_admin' | null },
}
let mockAdminAccess = {
  isOperator: false,
}
let mockHypeContext: any = null
const mockSaveMessageToLibrary = jest.fn()

jest.mock('../src/config', () => ({
  PRESENCE_INTERVAL_MS: 30000,
  MESSAGE_FETCH_LIMIT: 40,
}))

jest.mock('../src/hooks/useAuth', () => ({
  useAuth: () => mockAuthState,
}))

jest.mock('../src/hooks/useAdminAccess', () => ({
  useAdminAccess: () => mockAdminAccess,
}))

jest.mock('../src/hooks/useHype', () => ({
  useOptionalHype: () => mockHypeContext,
}))

jest.mock('../src/hooks/useToneAnalysisEnabled')
jest.mock('../src/lib/messageLibrary', () => ({
  saveMessageToLibrary: (...args: unknown[]) => mockSaveMessageToLibrary(...args),
}))
jest.mock('../src/lib/linkPreview', () => ({
  tokenizeMessageText: jest.requireActual('../src/lib/linkPreview').tokenizeMessageText,
  extractFirstMessageUrl: jest.requireActual('../src/lib/linkPreview').extractFirstMessageUrl,
  fetchLinkPreview: jest.fn(() => new Promise(() => {})),
}))

const mockedToneEnabled = useToneAnalysisEnabled as jest.MockedFunction<typeof useToneAnalysisEnabled>

const baseMessage = {
  id: 'm1',
  user_id: 'u1',
  content: '',
  message_type: 'image',
  file_url: 'https://example.com/test.png',
  reactions: {},
  pinned: false,
  created_at: '2020-01-01',
  updated_at: '2020-01-01',
  user: {
    id: 'u1',
    email: '',
    username: 'alice',
    display_name: 'Alice',
    status: 'online',
    status_message: '',
    color: 'red',
    last_active: '',
    created_at: '',
    updated_at: ''
  }
} as unknown as Message

const fireChatImagePointer = (
  element: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  options: {
    pointerId: number
    clientX: number
    clientY: number
    button?: number
    isPrimary?: boolean
  }
) => {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: options.button ?? 0,
    clientX: options.clientX,
    clientY: options.clientY,
  })

  Object.defineProperty(event, 'pointerId', {
    configurable: true,
    value: options.pointerId,
  })
  Object.defineProperty(event, 'isPrimary', {
    configurable: true,
    value: options.isPrimary ?? true,
  })

  fireEvent(element, event)
}

beforeEach(() => {
  mockAuthState = {
    user: { id: 'u1' },
    profile: { id: 'u1', admin_role: null },
  }
  mockAdminAccess = { isOperator: false }
  mockHypeContext = null
  mockSaveMessageToLibrary.mockReset()
  mockSaveMessageToLibrary.mockResolvedValue({})
  mockedToneEnabled.mockReturnValue({ enabled: true, setEnabled: jest.fn() })
})

test('renders image message', () => {
  render(
    <MessageItem
      message={baseMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const img = screen.getByAltText(/uploaded image/i)
  expect(img).toHaveAttribute('src', baseMessage.file_url)
  expect(img).toHaveClass('w-40', 'aspect-[9/16]', 'object-cover')
  expect(img).not.toHaveClass('h-auto', 'aspect-[4/3]')
  expect(img).toHaveAttribute('width', '1080')
  expect(img).toHaveAttribute('height', '1920')
})

test.each(['image', 'video', 'file'] as const)('renders %s captions with the attachment', message_type => {
  const caption = 'Text sent together with the attachment'
  const content = message_type === 'image' ? caption : JSON.stringify({ name: 'shared.mp4', size: 12, type: 'video/mp4', caption })
  const { container } = render(
    <MessageItem
      message={{ ...baseMessage, message_type, content }}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
    />
  )
  expect(screen.getByText(caption)).toBeVisible()
  if (message_type === 'video') {
    expect(container.querySelector('video')).toHaveAttribute('src', baseMessage.file_url)
    expect(container.querySelector('video')).toHaveAttribute('controls')
  }
  if (message_type === 'file') expect(screen.getByRole('link', { name: 'shared.mp4' })).toHaveAttribute('href', baseMessage.file_url)
})

test('adjusts image thumbnail orientation after the image dimensions load', () => {
  render(
    <MessageItem
      message={baseMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const img = screen.getByAltText(/uploaded image/i)
  Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 1600 })
  Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 900 })

  act(() => {
    fireEvent.load(img)
  })

  expect(img).toHaveClass('aspect-video')
  expect(img).not.toHaveClass('aspect-[9/16]')
})

test('shrink-wraps hyped image media frames to the rendered image', () => {
  const hypedImageMessage = {
    ...baseMessage,
    hype_count: 2,
    hype_users: [{ user_id: 'u2', display_name: 'Bob', username: 'bob' }],
    reactions: {
      '\u2764\uFE0F': { count: 3, users: ['u2', 'u3', 'u4'] },
    },
  } as unknown as Message

  render(
    <MessageItem
      message={hypedImageMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const img = screen.getByAltText(/uploaded image/i)
  const mediaFrame = img.closest('[data-chat-media-frame="true"]')
  const bubbleShell = screen.getByTestId('message-bubble-shell')

  expect(mediaFrame).not.toBeNull()
  expect(mediaFrame).toHaveClass('chat-media-frame', 'inline-block', 'hype-message-shell', 'chat-media-frame--hyped')
  expect(mediaFrame).not.toHaveClass('hype-message-bubble')
  expect(mediaFrame).toHaveAttribute('data-hype-tier', '2')
  expect(bubbleShell).not.toHaveClass('hype-message-shell')
  expect(img).toHaveClass('block', 'w-40')
  expect(mediaFrame?.querySelector('.chat-media-frame__hype')).toBeInTheDocument()
  expect(mediaFrame?.querySelector('.chat-media-frame__reactions')).not.toBeInTheDocument()
  expect(within(mediaFrame as HTMLElement).getByRole('button', { name: /Hyped by Bob/i })).toBeInTheDocument()
  expect(within(mediaFrame as HTMLElement).getByText('3')).toBeInTheDocument()
})

test('opens uploaded images in a top-level mobile-safe viewer', async () => {
  render(
    <MessageItem
      message={baseMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  await act(async () => {
    await userEvent.click(screen.getByAltText(/uploaded image/i))
  })

  const dialog = screen.getByRole('dialog', { name: /uploaded image/i })
  expect(dialog).toHaveClass('fixed', 'inset-0', 'z-[120]')
  expect(dialog.querySelector('[data-zoomable-image-frame="true"]')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /close image/i })).toBeInTheDocument()
})

test.each(['\u2764\uFE0F', '\u2764'])('tapping an unhearted image count reuses %s and a downward swipe closes its viewer', async emoji => {
  const onToggleReaction = jest.fn().mockResolvedValue(undefined)
  render(
    <MessageItem message={{ ...baseMessage, reactions: { [emoji]: { count: 1, users: ['another-user'] } } }}
      onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
      onToggleReaction={onToggleReaction} />
  )
  await act(async () => { await userEvent.click(screen.getByRole('button', { name: 'Heart image, 1 heart' })) })
  expect(onToggleReaction).toHaveBeenCalledTimes(1)
  expect(onToggleReaction).toHaveBeenCalledWith(baseMessage.id, emoji)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await act(async () => { await userEvent.click(screen.getByAltText(/uploaded image/i)) })
  const dialog = await screen.findByRole('dialog', { name: /uploaded image/i })
  const frame = dialog.querySelector('[data-zoomable-image-frame]')!
  fireChatImagePointer(frame, 'pointerdown', { pointerId: 1, clientX: 60, clientY: 20 })
  fireChatImagePointer(frame, 'pointerup', { pointerId: 1, clientX: 64, clientY: 140 })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

test('hides quick reactions for image messages and exposes full radial image controls', async () => {
  jest.useFakeTimers()
  const onToggleReaction = jest.fn().mockResolvedValue(undefined)
  const postMessage = jest.fn()
  window.ReactNativeWebView = { postMessage }
  window.__SHADOWCHAT_NATIVE_HAPTICS__ = true
  setNativeHapticPreferences({ enabled: true, style: 'standard' })

  try {
    render(
      <MessageItem
        message={baseMessage}
        onEdit={async () => {}}
        onDelete={async () => {}}
        onTogglePin={async () => {}}
        onToggleReaction={onToggleReaction}
        onJumpToMessage={() => {}}
        containerRef={React.createRef()}
      />
    )

    act(() => {
      fireEvent.mouseEnter(screen.getByTestId('message-bubble-shell'))
    })
    expect(screen.queryByRole('button', { name: `React with ${String.fromCodePoint(0x1F44D)}` })).not.toBeInTheDocument()

    const radialShell = screen.getByAltText(/uploaded image/i).closest('.chat-image-radial-heart-shell')
    expect(radialShell).not.toBeNull()

    fireChatImagePointer(radialShell!, 'pointerdown', {
      pointerId: 7,
      button: 0,
      clientX: 160,
      clientY: 320,
    })
    act(() => {
      jest.advanceTimersByTime(440)
    })
    expect(screen.getByTestId('chat-image-radial-menu')).toBeInTheDocument()
    expect(radialShell).toHaveClass('shadow-pin-action-card--active-left')
    expect(document.documentElement.style.userSelect).toBe('none')
    expect(document.body.style.userSelect).toBe('none')
    expect(screen.getByTestId('chat-image-radial-action-share')).toBeInTheDocument()
    expect(screen.getByTestId('chat-image-radial-action-heart')).toBeInTheDocument()
    expect(screen.getByTestId('chat-image-radial-action-open')).toBeInTheDocument()

    const selectStart = new Event('selectstart', { bubbles: true, cancelable: true })
    document.dispatchEvent(selectStart)
    expect(selectStart.defaultPrevented).toBe(true)

    fireChatImagePointer(radialShell!, 'pointermove', {
      pointerId: 7,
      clientX: 212,
      clientY: 230,
    })
    expect(screen.getByTestId('chat-image-radial-menu')).toHaveAttribute('data-selected-action', 'heart')

    await act(async () => {
      fireChatImagePointer(radialShell!, 'pointerup', {
        pointerId: 7,
        clientX: 212,
        clientY: 230,
      })
      await Promise.resolve()
    })

    expect(onToggleReaction).toHaveBeenCalledWith(baseMessage.id, '\u2764\uFE0F')
    expect(postMessage.mock.calls.filter(([command]) => JSON.parse(command).type === 'play_haptic')).toHaveLength(1)
    expect(screen.getByTestId('chat-image-heart-feedback')).toHaveClass('chat-image-action-feedback')
    expect(screen.getByTestId('chat-image-heart-feedback')).toHaveAttribute('data-action', 'heart')
    expect(screen.getByTestId('chat-image-heart-wash')).toBeInTheDocument()
    expect(document.documentElement.style.userSelect).toBe('')
    expect(document.body.style.userSelect).toBe('')
  } finally {
    delete window.ReactNativeWebView
    delete window.__SHADOWCHAT_NATIVE_HAPTICS__
    setNativeHapticPreferences({ enabled: false, style: 'standard' })
    act(() => {
      jest.runOnlyPendingTimers()
    })
    jest.useRealTimers()
  }
})

test('opens uploaded images from the radial full screen control', async () => {
  jest.useFakeTimers()

  try {
    render(
      <MessageItem
        message={baseMessage}
        onEdit={async () => {}}
        onDelete={async () => {}}
        onTogglePin={async () => {}}
        onToggleReaction={async () => {}}
        onJumpToMessage={() => {}}
        containerRef={React.createRef()}
      />
    )

    const radialShell = screen.getByAltText(/uploaded image/i).closest('.chat-image-radial-heart-shell')
    expect(radialShell).not.toBeNull()

    fireChatImagePointer(radialShell!, 'pointerdown', {
      pointerId: 9,
      button: 0,
      clientX: 160,
      clientY: 320,
    })
    act(() => {
      jest.advanceTimersByTime(440)
    })

    fireChatImagePointer(radialShell!, 'pointermove', {
      pointerId: 9,
      clientX: 255,
      clientY: 278,
    })
    expect(screen.getByTestId('chat-image-radial-menu')).toHaveAttribute('data-selected-action', 'open')

    await act(async () => {
      fireChatImagePointer(radialShell!, 'pointerup', {
        pointerId: 9,
        clientX: 255,
        clientY: 278,
      })
      await Promise.resolve()
    })

    expect(screen.getByRole('dialog', { name: /uploaded image/i })).toBeInTheDocument()
  } finally {
    act(() => {
      jest.runOnlyPendingTimers()
    })
    jest.useRealTimers()
  }
})

test('renders audio message', () => {
  const audioMessage = {
    ...baseMessage,
    message_type: 'audio',
    audio_url: 'https://example.com/test.webm',
  } as Message

  const { container } = render(
    <MessageItem
      message={audioMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const audio = container.querySelector('audio')
  expect(audio).toHaveAttribute('src', audioMessage.audio_url)
})

test('renders video message', () => {
  const videoMeta = JSON.stringify({ name: 'clip.mp4', size: 512, type: 'video/mp4' })
  const videoMessage = {
    ...baseMessage,
    message_type: 'video',
    content: videoMeta,
    file_url: 'https://example.com/clip.mp4',
  } as Message

  const { container } = render(
    <MessageItem
      message={videoMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const video = container.querySelector('video')
  expect(video).toHaveAttribute('src', videoMessage.file_url)
  expect(video).toHaveAttribute('controls')
  expect(video).toHaveClass('w-40', 'aspect-[9/16]', 'object-cover')
  expect(video).toHaveAttribute('width', '1080')
  expect(video).toHaveAttribute('height', '1920')
  expect(video).not.toHaveClass('border', 'bg-black', 'shadow-[var(--shadow-panel)]')
  const mediaFrame = video?.closest('[data-chat-media-frame="true"]')
  expect(mediaFrame).not.toBeNull()
  expect(mediaFrame).toHaveClass('chat-media-frame', 'inline-block', 'max-w-full')
  expect(mediaFrame).not.toHaveClass('hype-message-bubble')
  expect(mediaFrame).not.toHaveClass('border', 'bg-[var(--bg-panel)]')
  expect(mediaFrame?.parentElement).toHaveClass('bg-transparent', 'px-0', 'py-0', 'shadow-none')
  expect(mediaFrame?.parentElement).not.toHaveClass('border', 'bg-[var(--bg-panel)]')
  expect(screen.queryByRole('link', { name: /clip.mp4/i })).not.toBeInTheDocument()
})

test('adjusts video thumbnail orientation after metadata loads', () => {
  const videoMessage = {
    ...baseMessage,
    message_type: 'video',
    content: '',
    file_url: 'https://example.com/clip.mp4',
  } as Message

  const { container } = render(
    <MessageItem
      message={videoMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const video = container.querySelector('video') as HTMLVideoElement
  Object.defineProperty(video, 'videoWidth', { configurable: true, value: 1920 })
  Object.defineProperty(video, 'videoHeight', { configurable: true, value: 1080 })

  act(() => {
    fireEvent.loadedMetadata(video)
  })

  expect(video).toHaveClass('aspect-video')
  expect(video).not.toHaveClass('aspect-[9/16]')
})

test('renders file message', () => {
  const fileMeta = JSON.stringify({ name: 'doc.txt', size: 10, type: 'text/plain' })
  const fileMessage = {
    ...baseMessage,
    message_type: 'file',
    content: fileMeta,
    file_url: 'https://example.com/doc.txt',
  } as Message

  render(
    <MessageItem
      message={fileMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const link = screen.getByRole('link', { name: /doc.txt/i })
  expect(link).toHaveAttribute('href', fileMessage.file_url)
})

test('lets an app operator delete a normal user group message', async () => {
  mockAuthState = {
    user: { id: 'admin-1' },
    profile: { id: 'admin-1', admin_role: 'sub_admin' },
  }
  mockAdminAccess = { isOperator: true }
  const onDelete = jest.fn()
  const normalUserMessage = {
    ...baseMessage,
    user_id: 'u2',
    message_type: 'text',
    content: 'needs moderation',
    user: {
      ...baseMessage.user,
      id: 'u2',
      admin_role: null,
    },
  } as Message

  render(
    <MessageItem
      message={normalUserMessage}
      onEdit={async () => {}}
      onDelete={onDelete}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  await act(async () => {
    await userEvent.click(screen.getByRole('button', { name: /message actions/i }))
  })
  await act(async () => {
    await userEvent.click(screen.getByRole('menuitem', { name: /^delete$/i }))
  })

  await waitFor(() => {
    expect(screen.queryByRole('menu', { name: /message options/i })).not.toBeInTheDocument()
  })

  expect(onDelete).toHaveBeenCalledWith('m1')
})

test('does not let an operator delete another operator group message', async () => {
  mockAuthState = {
    user: { id: 'admin-1' },
    profile: { id: 'admin-1', admin_role: 'sub_admin' },
  }
  mockAdminAccess = { isOperator: true }
  const operatorMessage = {
    ...baseMessage,
    user_id: 'u2',
    message_type: 'text',
    content: 'operator message',
    user: {
      ...baseMessage.user,
      id: 'u2',
      admin_role: 'sub_admin',
    },
  } as Message

  render(
    <MessageItem
      message={operatorMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  await act(async () => {
    await userEvent.click(screen.getByRole('button', { name: /message actions/i }))
  })

  expect(screen.queryByRole('menuitem', { name: /^delete$/i })).not.toBeInTheDocument()
  fireEvent.keyDown(document, { key: 'Escape' })
})

test('saves a delivered General Chat message from its actions menu', async () => {
  jest.useFakeTimers()
  const deliveredMessage = {
    ...baseMessage,
    message_type: 'text',
    content: 'Keep this one',
  } as Message

  try {
    render(
      <MessageItem
        message={deliveredMessage}
        onEdit={async () => {}}
        onDelete={async () => {}}
        onTogglePin={async () => {}}
        onToggleReaction={async () => {}}
        onJumpToMessage={() => {}}
        containerRef={React.createRef()}
      />
    )

    fireEvent.click(screen.getByRole('button', { name: /message actions/i }))
    act(() => { jest.advanceTimersByTime(400) })
    fireEvent.click(screen.getByRole('menuitem', { name: /^save$/i }))
    await act(async () => { await Promise.resolve() })

    expect(mockSaveMessageToLibrary).toHaveBeenCalledWith({ source: 'general', messageId: 'm1' })
  } finally {
    act(() => { jest.runOnlyPendingTimers() })
    jest.useRealTimers()
  }
})

test('renders audio file preview', () => {
  const fileMeta = JSON.stringify({ name: 'sound.mp3', size: 123, type: 'audio/mpeg' })
  const audioFile = {
    ...baseMessage,
    message_type: 'file',
    content: fileMeta,
    file_url: 'https://example.com/sound.mp3'
  } as Message

  const { container } = render(
    <MessageItem
      message={audioFile}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const audio = container.querySelector('audio')
  expect(audio).toHaveAttribute('src', audioFile.file_url)
})

test('message actions and the coordinated reaction picker have accessible labels', async () => {
  render(<MessageItem message={{ ...baseMessage, message_type: 'text', content: 'Focus message' } as Message}
    onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
    onToggleReaction={async () => {}} onJumpToMessage={() => {}} containerRef={React.createRef()}  />)
  fireEvent.click(screen.getByRole('button', { name: 'Message actions' }))
  expect(await screen.findByRole('button', { name: 'Add reaction' })).toBeInTheDocument()
  expect(screen.getByRole('dialog', { name: /Message from/ })).toBeInTheDocument()
})

test('applies user color to the avatar', () => {
  const colored = {
    ...baseMessage,
    message_type: 'text',
    content: 'hello',
    user: { ...baseMessage.user, color: '#ff0000' }
  } as Message

  render(
    <MessageItem
      message={colored}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const avatarInitial = screen.getByText('A')
  expect(avatarInitial.parentElement).toHaveStyle('background-color: #ff0000')
})

test('opens a public profile popup from the message avatar', async () => {
  const textMessage = {
    ...baseMessage,
    message_type: 'text',
    content: 'hello',
    user: {
      ...baseMessage.user,
      banner_url: 'https://example.com/banner.png',
      status_message: 'Available for field work.',
    },
  } as Message

  render(
    <MessageItem
      message={textMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  await act(async () => {
    await userEvent.click(screen.getByRole('button', { name: /open alice's profile/i }))
  })

  expect(screen.getByRole('dialog', { name: /alice/i })).toBeInTheDocument()
  expect(screen.getByText('Available for field work.')).toBeInTheDocument()
})

test('shows tone indicator emoji', () => {
  const textMessage = {
    ...baseMessage,
    message_type: 'text',
    content: 'I love this!',
  } as Message

  render(
    <MessageItem
      message={textMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const indicator = screen.getByTestId('tone-indicator')
  expect(indicator).toHaveTextContent('😊')
})

test('hides tone indicator when disabled', () => {
  mockedToneEnabled.mockReturnValue({ enabled: false, setEnabled: jest.fn() })
  const textMessage = {
    ...baseMessage,
    message_type: 'text',
    content: 'hello there',
  } as Message

  render(
    <MessageItem
      message={textMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  expect(screen.queryByTestId('tone-indicator')).toBeNull()
})

test('renders message links as clickable anchors', () => {
  mockedToneEnabled.mockReturnValue({ enabled: false, setEnabled: jest.fn() })
  const textMessage = {
    ...baseMessage,
    message_type: 'text',
    content: 'check https://x.com/shadow/status/123',
  } as Message

  render(
    <MessageItem
      message={textMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const link = screen.getByRole('link', { name: 'https://x.com/shadow/status/123' })
  expect(link).toHaveAttribute('href', 'https://x.com/shadow/status/123')
  expect(link).toHaveAttribute('target', '_blank')
})

test('reserves mobile gutter for message actions on long text', () => {
  mockedToneEnabled.mockReturnValue({ enabled: false, setEnabled: jest.fn() })
  const textMessage = {
    ...baseMessage,
    message_type: 'text',
    content: 'this is a very long mobile message that should wrap before the action button is pushed outside the viewport',
  } as Message

  render(
    <MessageItem
      message={textMessage}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  expect(screen.getByTestId('message-bubble-shell')).toHaveClass('max-w-[calc(100%-3rem)]')
  expect(screen.getByTestId('message-bubble-shell')).toHaveClass('md:max-w-full')
})

test('prevents the message actions button from stealing composer focus', () => {
  render(
    <MessageItem
      message={{ ...baseMessage, message_type: 'text', content: 'focus check' } as Message}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  const actionsButton = screen.getByRole('button', { name: /message actions/i })
  expect(fireEvent.pointerDown(actionsButton)).toBe(false)
  expect(fireEvent.mouseDown(actionsButton)).toBe(false)
})

test('hover alone never opens a competing quick-reaction rail', async () => {
  render(<MessageItem message={{ ...baseMessage, message_type: 'text', content: 'Focus message' } as Message}
    onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
    onToggleReaction={async () => {}} onJumpToMessage={() => {}} containerRef={React.createRef()}  />)
  fireEvent.mouseEnter(screen.getByTestId('message-bubble-shell'))
  expect(screen.queryByRole('toolbar', { name: 'Quick reactions' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Message actions' }))
  expect(await screen.findByRole('toolbar', { name: 'Quick reactions' })).toBeInTheDocument()
})

test('clicking reply preview triggers jump callback', async () => {
  const parent = { ...baseMessage, id: 'p1', content: 'parent', message_type: 'text' } as Message
  const reply = { ...baseMessage, id: 'c1', content: 'child', message_type: 'text', reply_to: 'p1' } as Message
  const cb = jest.fn()

  render(
    <MessageItem
      message={reply}
      parentMessage={parent}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={cb}
      containerRef={React.createRef()}
    />
  )

  const btn = screen.getByRole('button', { name: /view parent message/i })
  await act(async () => {
    await userEvent.click(btn)
  })
  expect(cb).toHaveBeenCalledWith('p1')
})

test('reply preview expands long parent messages in place', async () => {
  const longContent = [
    'first line of the original message',
    'second line with details',
    'third line with context',
    'fourth line that should start hidden until expanded',
  ].join('\n')
  const parent = { ...baseMessage, id: 'p1', content: longContent, message_type: 'text' } as Message
  const reply = { ...baseMessage, id: 'c1', content: 'child', message_type: 'text', reply_to: 'p1' } as Message

  render(
    <MessageItem
      message={reply}
      parentMessage={parent}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      onJumpToMessage={() => {}}
      containerRef={React.createRef()}
    />
  )

  expect(screen.getByTestId('reply-parent-preview')).toHaveClass('line-clamp-3')
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /show full message/i }))
  })
  expect(screen.getByTestId('reply-parent-preview')).not.toHaveClass('line-clamp-3')
  expect(screen.getByText(/fourth line that should start hidden/i)).toBeInTheDocument()
})

test('reactions dispatch once to the selected message and close its composition', async () => {
  const onReact = jest.fn()
  render(<MessageItem message={{ ...baseMessage, message_type: 'text', content: 'Focus message' } as Message}
    onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
    onJumpToMessage={() => {}} containerRef={React.createRef()} onToggleReaction={onReact} />)
  fireEvent.click(screen.getByRole('button', { name: 'Message actions' }))
  fireEvent.click(await screen.findByRole('button', { name: 'React with 👍' }))
  expect(onReact).toHaveBeenCalledTimes(1)
  expect(onReact).toHaveBeenCalledWith('m1', '👍')
  expect(screen.queryByRole('dialog', { name: /Message from/ })).toBeNull()
})

test('renders Hype system events as lightweight non-reactable rows', () => {
  render(
    <MessageItem
      message={{ ...baseMessage, message_type: 'hype', content: 'hyped' } as Message}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      containerRef={React.createRef()}
    />
  )

  expect(screen.getByTestId('hype-system-event')).toHaveTextContent('Alice hyped')
  expect(screen.queryByRole('button', { name: /message actions/i })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /add reaction/i })).not.toBeInTheDocument()
})

test('offers Hype for another user message and calls the Hype action', async () => {
  const hypeMessage = jest.fn().mockResolvedValue(null)
  mockHypeContext = {
    status: { used: 0, remaining: 2, limit_per_day: 2, reset_at: '2026-06-08T04:00:00Z' },
    hypingMessageIds: new Set<string>(),
    hypeMessage,
  }

  render(
    <MessageItem
      message={{
        ...baseMessage,
        user_id: 'u2',
        message_type: 'text',
        content: 'good news',
        user: { ...(baseMessage.user as any), id: 'u2', display_name: 'Bob', username: 'bob' },
      } as Message}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      containerRef={React.createRef()}
    />
  )

  act(() => {
    fireEvent.click(screen.getByRole('button', { name: /message actions/i }))
  })
  const hypeAction = await screen.findByRole('menuitem', { name: /hype/i })
  act(() => {
    fireEvent.click(hypeAction)
  })

  expect(hypeMessage).toHaveBeenCalledWith('m1')
})

test('shows Hype count and tap list on celebrated messages', async () => {
  render(
    <MessageItem
      message={{
        ...baseMessage,
        message_type: 'text',
        content: 'celebrated',
        hype_count: 3,
        hype_users: [
          { user_id: 'u2', display_name: 'Bob', username: 'bob' },
          { user_id: 'u3', display_name: 'Maya', username: 'maya' },
        ],
      } as Message}
      onEdit={async () => {}}
      onDelete={async () => {}}
      onTogglePin={async () => {}}
      onToggleReaction={async () => {}}
      containerRef={React.createRef()}
    />
  )

  const chip = screen.getByRole('button', { name: /hyped by bob, maya/i })
  expect(chip).toHaveTextContent('3')

  act(() => {
    fireEvent.click(chip)
  })

  expect(screen.getByText('Hyped by')).toBeInTheDocument()
  expect(screen.getByText('Bob')).toBeInTheDocument()
  expect(screen.getByText('Maya')).toBeInTheDocument()
})

test('Escape dismisses the coordinated overlay and returns to its message trigger', async () => {
  render(<MessageItem message={{ ...baseMessage, message_type: 'text', content: 'Focus message' } as Message}
    onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
    onToggleReaction={async () => {}} onJumpToMessage={() => {}} containerRef={React.createRef()}  />)
  const trigger = screen.getByRole('button', { name: 'Message actions' })
  fireEvent.click(trigger)
  await screen.findByRole('dialog', { name: /Message from/ })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog', { name: /Message from/ })).toBeNull()
  expect(document.activeElement).toBe(trigger)
})

test('touch reaction activation preserves an existing unsent composer value', async () => {
  const composer = document.createElement('textarea'); composer.value = 'Unsent draft'; document.body.appendChild(composer)
  try {
    render(<MessageItem message={{ ...baseMessage, message_type: 'text', content: 'Focus message' } as Message}
    onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
    onToggleReaction={async () => {}} onJumpToMessage={() => {}} containerRef={React.createRef()}  />)
    fireEvent.click(screen.getByRole('button', { name: 'Message actions' }))
    const reaction = await screen.findByRole('button', { name: 'React with 👍' })
    fireEvent.pointerDown(reaction, { pointerType: 'touch' }); fireEvent.click(reaction)
    expect(composer.value).toBe('Unsent draft')
    expect(screen.queryByRole('dialog', { name: /Message from/ })).toBeNull()
  } finally { composer.remove() }
})

test('the selected message, reactions and permission-aware menu share one composition', async () => {
  render(<MessageItem message={{ ...baseMessage, message_type: 'text', content: 'Focus message' } as Message}
    onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
    onToggleReaction={async () => {}} onJumpToMessage={() => {}} containerRef={React.createRef()}  />)
  fireEvent.click(screen.getByRole('button', { name: 'Message actions' }))
  const dialog = await screen.findByRole('dialog', { name: /Message from/ })
  expect(within(dialog).getByRole('toolbar', { name: 'Quick reactions' })).toBeInTheDocument()
  expect(within(dialog).getByRole('menu')).toBeInTheDocument()
  expect(screen.getAllByTestId('message-focus-layer')).toHaveLength(1)
  expect(screen.getByTestId('message-focus-preview')).toBeInTheDocument()
})

test('the full emoji picker replaces the action composition instead of stacking menus', async () => {
  render(<MessageItem message={{ ...baseMessage, message_type: 'text', content: 'Focus message' } as Message}
    onEdit={async () => {}} onDelete={async () => {}} onTogglePin={async () => {}}
    onToggleReaction={async () => {}} onJumpToMessage={() => {}} containerRef={React.createRef()}  />)
  fireEvent.click(screen.getByRole('button', { name: 'Message actions' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Add reaction' }))
  expect(screen.queryByRole('menu')).toBeNull()
  expect(screen.getAllByTestId('message-focus-layer')).toHaveLength(1)
  expect(screen.getByTestId('message-focus-layer')).toHaveAttribute('data-message-focus-mode', 'picker')
})
