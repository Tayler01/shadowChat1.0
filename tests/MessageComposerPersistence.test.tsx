import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { MobileChatFooter } from '../src/components/layout/MobileChatFooter'
import { useStagedAttachments } from '../src/hooks/useStagedAttachments'

let mockDesktop = false
jest.mock('../src/hooks/useIsDesktop', () => ({ useIsDesktop: () => mockDesktop }))
jest.mock('../src/components/layout/MobileNav', () => ({ MobileNav: () => null }))

it('preserves the same composer, draft and in-flight staged file through phone landscape/desktop breakpoints', async () => {
  let signal: AbortSignal | undefined
  const uploading = new Promise<string>(() => {})
  const upload = jest.fn((_file, options) => { signal = options.signal; return uploading })
  function Composer() {
    const [text, setText] = useState('')
    const staged = useStagedAttachments({ scopeKey: 'viewer:general', validate: () => {}, upload, send: async () => true })
    return <><textarea aria-label="Draft" value={text} onChange={e => setText(e.target.value)} />
      <button onClick={() => staged.addFiles([new File(['image'], 'photo.png', { type: 'image/png' })])}>Attach</button>
      <button onClick={() => void staged.sendAll()}>Upload</button>
      {staged.items.map(item => <span key={item.id}>{item.file.name}:{item.status}</span>)}</>
  }
  const view = () => <MobileChatFooter currentView="chat" onViewChange={() => {}} desktopInline><Composer /></MobileChatFooter>
  const { rerender, unmount } = render(view())
  const field = screen.getByRole('textbox', { name: 'Draft' })
  fireEvent.change(field, { target: { value: 'reply with attachment' } }); fireEvent.click(screen.getByText('Attach'))
  await act(async () => fireEvent.click(screen.getByText('Upload')))
  expect(screen.getByText('photo.png:uploading')).toBeInTheDocument()
  for (const desktop of [true, false]) {
    mockDesktop = desktop; rerender(view())
    expect(screen.getByRole('textbox', { name: 'Draft' })).toBe(field)
    expect(field).toHaveValue('reply with attachment')
    expect(screen.getByText('photo.png:uploading')).toBeInTheDocument()
    expect(signal?.aborted).toBe(false)
  }
  unmount(); expect(signal?.aborted).toBe(true)
})
