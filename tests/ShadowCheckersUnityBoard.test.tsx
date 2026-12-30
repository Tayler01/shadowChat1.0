import { cleanup, fireEvent, render, screen, act, within } from '@testing-library/react'
import React, { createRef } from 'react'
import { ComfortProvider } from '../src/hooks/useComfortPreferences'
import { ShadowCheckersUnityBoard, type ShadowCheckersBoardControls } from '../src/features/games/shadow-checkers/components/ShadowCheckersUnityBoard'
import { createInitialBoard, getLegalMoves } from '../src/features/games/shadow-checkers/engine/checkers'

test('rejects messages from another frame and releases Unity for accessible controls', () => {
  const controls = createRef<ShadowCheckersBoardControls>()
  render(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} state={createInitialBoard()} viewerSlot="player_one" legalMoves={[]} /></ComfortProvider>)
  const iframe = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  act(() => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: window, data: { version: 1, type: 'ready' } })))
  expect(screen.getByText('Preparing your table')).toBeInTheDocument()
  act(() => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { version: 1, type: 'ready' } })))
  expect(screen.queryByText('Preparing your table')).not.toBeInTheDocument()
  act(() => controls.current?.toggleAccessibleBoard())
  expect(screen.queryByTitle('Shadow Checkers 3D board')).not.toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /^Silver piece, [A-H][1-3]$/ })).toHaveLength(12)
  expect(screen.getAllByRole('button', { name: /^Black piece, [A-H][6-8]$/ })).toHaveLength(12)
  expect(screen.queryByRole('button', { name: /player_|board square|move here/i })).not.toBeInTheDocument()
})

test('instant board never loads Unity and teaches only the current interaction', () => {
  const state = createInitialBoard()
  const table = (selectedPieceId?: string, showHints = true, disabled = false) => (
    <ComfortProvider><ShadowCheckersUnityBoard initialFlat state={state} viewerSlot="player_one"
      selectedPieceId={selectedPieceId} showHints={showHints} disabled={disabled}
      legalMoves={getLegalMoves(state, 'player_one', selectedPieceId)} /></ComfortProvider>
  )
  const view = render(table())
  expect(view.container.querySelector('iframe')).toBeNull()
  const note = () => view.container.querySelector('.sc-notation')?.textContent
  expect(note()).toBe('Tap a piece to begin')
  view.rerender(table('p1-5-2'))
  expect(note()).toBe('Choose a marked square')
  view.rerender(table('p1-5-4', false))
  expect(note()).toBe('Choose a landing')
  view.rerender(table())
  expect(note()).toBe('Tap a piece to begin')
  view.rerender(table(undefined, true, true))
  expect(note()).toBe('No clock')
})

function renderAccessibleBoard(props: Partial<React.ComponentProps<typeof ShadowCheckersUnityBoard>> = {}) {
  const controls = createRef<ShadowCheckersBoardControls>()
  const view = render(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} state={createInitialBoard()} viewerSlot="player_one" legalMoves={[]} {...props} /></ComfortProvider>)
  act(() => controls.current?.toggleAccessibleBoard())
  const board = within(screen.getByRole('group', { name: 'Checkers board' }))
  const square = (row: number, col: number) => view.container.querySelector<HTMLButtonElement>(`[data-checkers-square="${row}-${col}"]`)!
  return { board, square }
}

test.each(['player_one', 'player_two', 'spectator'] as const)('every playable square has one canonical name from the %s viewpoint', viewerSlot => {
  const { board, square } = renderAccessibleBoard({ viewerSlot })
  const buttons = board.getAllByRole('button')
  const names = buttons.map(button => button.getAttribute('aria-label'))
  expect(names).toHaveLength(32)
  expect(new Set(names).size).toBe(32)
  // The reading order follows the rotated table; the names do not.
  expect(names[0]).toBe(viewerSlot === 'player_two' ? 'Silver piece, G1' : 'Black piece, B8')
  expect(square(5, 0)).toHaveAccessibleName('Silver piece, A3')
  expect(square(2, 7)).toHaveAccessibleName('Black piece, H6')
  expect(square(4, 1)).toHaveAccessibleName('Empty, B4')
  expect(square(4, 1)).toBeDisabled()
  // Unplayable squares stay inert and out of the accessibility tree.
  expect(square(0, 0)).toBeDisabled()
  expect(square(0, 0)).toHaveAttribute('aria-hidden', 'true')
  // Only the viewer's own pieces carry a selected state.
  const own = viewerSlot === 'spectator' ? [] : buttons.filter(button => button.getAttribute('aria-label')!.startsWith(viewerSlot === 'player_one' ? 'Silver' : 'Black'))
  expect(buttons.filter(button => button.hasAttribute('aria-pressed'))).toEqual(own)
  own.forEach(button => expect(button).toHaveAttribute('aria-pressed', 'false'))
})

test.each(['player_one', 'player_two'] as const)('a selected piece and its landing are named for what they do from the %s viewpoint', viewerSlot => {
  const state = { ...createInitialBoard(), turn: viewerSlot }
  const origin = viewerSlot === 'player_one' ? { id: 'p1-5-0', row: 5, col: 0, name: 'Silver piece, A3', landing: [4, 1], move: 'Move to B4' } : { id: 'p2-2-7', row: 2, col: 7, name: 'Black piece, H6', landing: [3, 6], move: 'Move to G5' }
  const onSelectMove = jest.fn()
  const onSelectPiece = jest.fn()
  const { board, square } = renderAccessibleBoard({ state, viewerSlot, selectedPieceId: origin.id, legalMoves: getLegalMoves(state, viewerSlot, origin.id), onSelectMove, onSelectPiece })
  expect(board.getAllByRole('button', { pressed: true })).toEqual([square(origin.row, origin.col)])
  expect(square(origin.row, origin.col)).toHaveAccessibleName(origin.name)
  const landing = board.getByRole('button', { name: origin.move })
  expect(landing).toBe(square(origin.landing[0], origin.landing[1]))
  expect(landing).not.toHaveAttribute('aria-pressed')
  // Native buttons: focusable in place, with no tabindex of their own.
  landing.focus()
  expect(landing).toHaveFocus()
  expect(landing).not.toHaveAttribute('tabindex')
  fireEvent.click(landing)
  expect(onSelectMove).toHaveBeenCalledTimes(1)
  expect(onSelectMove.mock.calls[0][0]).toMatchObject({ pieceId: origin.id, captures: [] })
  expect(onSelectMove.mock.calls[0][0].path.slice(-1)[0]).toEqual({ row: origin.landing[0], col: origin.landing[1] })
  fireEvent.click(square(origin.row, origin.col))
  expect(onSelectPiece).toHaveBeenCalledWith(state.pieces.find(piece => piece.id === origin.id))
})

test('quick-tap and capture landings say which piece moves and what it takes', () => {
  const opening = createInitialBoard()
  const quiet = getLegalMoves(opening, 'player_one', 'p1-5-6').filter(move => move.path[1].col === 7)
  const first = renderAccessibleBoard({ legalMoves: quiet })
  expect(first.square(4, 7)).toHaveAccessibleName('Move G3 to H4')
  expect(first.board.queryByRole('button', { pressed: true })).not.toBeInTheDocument()
  cleanup()

  const state = {
    ...opening,
    pieces: [
      { id: 'jump', owner: 'player_one' as const, row: 5, col: 0, king: false },
      { id: 'victim', owner: 'player_two' as const, row: 4, col: 1, king: true },
    ],
  }
  const legalMoves = getLegalMoves(state, 'player_one', 'jump')
  const unselected = renderAccessibleBoard({ state, legalMoves })
  expect(unselected.square(3, 2)).toHaveAccessibleName('Capture 1 piece from A3, land on C5')
  expect(unselected.square(4, 1)).toHaveAccessibleName('Black king, B4')
  cleanup()

  const onSelectMove = jest.fn()
  const selected = renderAccessibleBoard({ state, legalMoves, selectedPieceId: 'jump', onSelectMove })
  fireEvent.click(selected.board.getByRole('button', { name: 'Capture 1 piece, land on C5' }))
  expect(onSelectMove.mock.calls[0][0]).toMatchObject({ pieceId: 'jump', captures: [{ row: 4, col: 1 }] })
  // With a piece selected, other empty playable squares stay reachable to explain a wrong landing.
  expect(selected.square(4, 3)).toHaveAccessibleName('Empty, D4')
  expect(selected.square(4, 3)).toBeEnabled()
})

test('a disabled board keeps its names and state but takes no input', () => {
  const onSelectPiece = jest.fn()
  const { board, square } = renderAccessibleBoard({ disabled: true, selectedPieceId: 'p1-5-0', onSelectPiece })
  board.getAllByRole('button').forEach(button => expect(button).toBeDisabled())
  expect(square(5, 0)).toHaveAccessibleName('Silver piece, A3')
  expect(square(5, 0)).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(square(5, 0))
  expect(onSelectPiece).not.toHaveBeenCalled()
})

test.each(['player_one', 'player_two'] as const)('the accessible board submits a king loop capture when its selected starting square is tapped (table seen as %s)', tableView => {
  const controls = createRef<ShadowCheckersBoardControls>()
  const state = {
    ...createInitialBoard(),
    pieces: [
      { id: 'king', owner: 'player_one' as const, row: 5, col: 2, king: true },
      ...[[4, 3], [2, 3], [2, 1], [4, 1]].map(([row, col], index) => ({ id: `enemy-${index}`, owner: 'player_two' as const, row, col, king: false })),
    ],
  }
  const legalMoves = getLegalMoves(state, 'player_one', 'king')
  const onSelectMove = jest.fn()
  const onSelectPiece = jest.fn()
  // The flipped table is the opponent's seat: same squares, same names, reversed order.
  render(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} state={state} viewerSlot={tableView} selectedPieceId="king" legalMoves={legalMoves} onSelectMove={onSelectMove} onSelectPiece={onSelectPiece} /></ComfortProvider>)
  act(() => controls.current?.toggleAccessibleBoard())
  const board = within(screen.getByRole('group', { name: 'Checkers board' }))
  const names = board.getAllByRole('button').map(button => button.getAttribute('aria-label'))
  expect(new Set(names).size).toBe(32)
  expect(names.filter(name => name!.startsWith('Black piece')).sort()).toEqual(['Black piece, B4', 'Black piece, B6', 'Black piece, D4', 'Black piece, D6'])
  expect(names.filter(name => /^(Move|Capture)/.test(name!))).toEqual([])
  // The occupied origin is the landing: its name says the tap captures, not deselects.
  const origin = board.getByRole('button', { name: 'Silver king, C3, capture 4 pieces and return here' })
  expect(origin).toHaveAttribute('data-checkers-square', '5-2')
  expect(origin).toHaveAttribute('aria-pressed', 'true')
  expect(board.getAllByRole('button', { pressed: true })).toEqual([origin])
  fireEvent.click(origin)
  expect(onSelectMove).toHaveBeenCalledTimes(1)
  expect(onSelectMove.mock.calls[0][0]).toMatchObject({ pieceId: 'king', captures: expect.any(Array) })
  expect(onSelectMove.mock.calls[0][0].captures).toHaveLength(4)
  expect(onSelectPiece).not.toHaveBeenCalled()
})

test('locks duplicate move input before React or server state changes', () => {
  const state = createInitialBoard()
  const onSelectMove = jest.fn()
  render(<ComfortProvider><ShadowCheckersUnityBoard state={state} viewerSlot="player_one" selectedPieceId="p1-5-0" legalMoves={getLegalMoves(state, 'player_one', 'p1-5-0')} onSelectMove={onSelectMove} /></ComfortProvider>)
  const iframe = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  const post = jest.spyOn(iframe.contentWindow!, 'postMessage')
  act(() => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { version: 1, type: 'ready' } })))
  const snapshot = post.mock.calls.find(call => call[0].type === 'snapshot')![0].value
  const move = () => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { version: 1, type: 'square', revision: snapshot.revision, row: 4, col: 1 } }))
  act(() => { move(); move() })
  expect(onSelectMove).toHaveBeenCalledTimes(1)
})

test('a synchronously rejected move releases input so another piece can be selected', () => {
  const state = createInitialBoard()
  const onSelectMove = jest.fn(() => false)
  const onSelectPiece = jest.fn()
  render(<ComfortProvider><ShadowCheckersUnityBoard state={state} viewerSlot="player_one" selectedPieceId="p1-5-0" legalMoves={getLegalMoves(state, 'player_one', 'p1-5-0')} onSelectMove={onSelectMove} onSelectPiece={onSelectPiece} /></ComfortProvider>)
  const iframe = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  const post = jest.spyOn(iframe.contentWindow!, 'postMessage')
  const emit = (data: object) => act(() => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { version: 1, ...data } })))
  emit({ type: 'ready' })
  const snapshot = post.mock.calls.find(call => call[0].type === 'snapshot')![0].value
  emit({ type: 'square', revision: snapshot.revision, row: 4, col: 1 })
  emit({ type: 'square', revision: snapshot.revision, row: 5, col: 2 })
  expect(onSelectMove).toHaveBeenCalledTimes(1)
  expect(onSelectPiece).toHaveBeenCalledWith(state.pieces.find(piece => piece.id === 'p1-5-2'))
  post.mockRestore()
})

test('presentation completion requires the current snapshot from its own frame and falls back without Unity', () => {
  const controls = createRef<ShadowCheckersBoardControls>()
  const state = createInitialBoard()
  const onPresentationComplete = jest.fn()
  const { rerender } = render(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} state={state} legalMoves={[]} onPresentationComplete={onPresentationComplete} /></ComfortProvider>)
  const iframe = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  const post = jest.spyOn(iframe.contentWindow!, 'postMessage')
  const receive = (data: object, source: Window = iframe.contentWindow!) => act(() => {window.dispatchEvent(new MessageEvent('message', {origin:location.origin,source,data:{version:1,...data}}))})
  receive({type:'ready'})
  const revision = post.mock.calls.filter(call => call[0].type === 'snapshot').slice(-1)[0][0].value.revision
  receive({type:'presented',revision},window)
  receive({type:'presented',revision:'stale'})
  expect(onPresentationComplete).not.toHaveBeenCalled()
  receive({type:'presented',revision})
  expect(onPresentationComplete).toHaveBeenLastCalledWith(state)
  onPresentationComplete.mockClear()
  const finished = {...state,winner:'player_one' as const}
  rerender(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} state={finished} legalMoves={[]} onPresentationComplete={onPresentationComplete} /></ComfortProvider>)
  receive({type:'presented',revision})
  expect(onPresentationComplete).not.toHaveBeenCalled()
  act(() => controls.current?.toggleAccessibleBoard())
  expect(onPresentationComplete).toHaveBeenLastCalledWith(finished)
  post.mockRestore()
})

test('a Unity load failure releases results without waiting for an animation timeout', () => {
  const state = {...createInitialBoard(),winner:'player_one' as const}
  const onPresentationComplete = jest.fn()
  render(<ComfortProvider><ShadowCheckersUnityBoard state={state} legalMoves={[]} onPresentationComplete={onPresentationComplete} /></ComfortProvider>)
  const iframe = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  act(() => {window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:iframe.contentWindow,data:{version:1,type:'error'}}))})
  expect(onPresentationComplete).toHaveBeenCalledWith(state)
})

test.each(['loading', 'failed'])('the %s table offers a playable board and releases its Unity frame', phase => {
  const state = createInitialBoard()
  const controls = createRef<ShadowCheckersBoardControls>()
  const onSelectPiece = jest.fn()
  render(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} state={state} viewerSlot="player_one" legalMoves={[]} onSelectPiece={onSelectPiece} /></ComfortProvider>)
  const title = 'Shadow Checkers 3D board'
  const frame = screen.getByTitle(title) as HTMLIFrameElement
  const source = frame.contentWindow
  const send = (type: string) => act(() => {
    window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source, data: { version: 1, type } }))
  })
  if (phase === 'failed') send('error')
  fireEvent.click(screen.getByRole('button', { name: 'Play now on accessible board (no 3D)' }))
  expect(screen.queryByTitle(title)).toBeNull()
  send('ready')
  expect(screen.queryByTitle(title)).toBeNull()
  const back = screen.getByRole('button', { name: 'Back to 3D table' })
  back.focus()
  fireEvent.click(back)
  expect(screen.getByRole('button', { name: 'Play now on accessible board (no 3D)' })).toHaveFocus()
  expect(screen.getAllByTitle(title)).toHaveLength(1)
  expect(screen.getByTitle(title)).not.toBe(frame)
  expect(onSelectPiece).not.toHaveBeenCalled()
})

test('a silent or blocked player exposes a retry while keeping the instant board available', () => {
  jest.useFakeTimers()
  try {
    render(<ComfortProvider><ShadowCheckersUnityBoard state={createInitialBoard()} viewerSlot="player_one" legalMoves={[]} /></ComfortProvider>)
    act(() => jest.advanceTimersByTime(15_000))
    expect(screen.queryByTitle('Shadow Checkers 3D board')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry 3D table' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Play now on accessible board (no 3D)' })).toBeEnabled()
  } finally {
    jest.useRealTimers()
  }
})

test('forward progress extends the deadline but repeated identical progress cannot hold it open', () => {
  jest.useFakeTimers()
  try {
    render(<ComfortProvider><ShadowCheckersUnityBoard state={createInitialBoard()} viewerSlot="player_one" legalMoves={[]} /></ComfortProvider>)
    const frame = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
    const progress = (value: number) => act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: frame.contentWindow, data: { version: 1, type: 'progress', value } }))
    })
    act(() => jest.advanceTimersByTime(14_000))
    progress(0.5)
    act(() => jest.advanceTimersByTime(29_000))
    progress(0.9)
    act(() => jest.advanceTimersByTime(29_000))
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '90')
    progress(0.9)
    act(() => jest.advanceTimersByTime(1_000))
    expect(screen.getByRole('button', { name: 'Retry 3D table' })).toBeEnabled()
  } finally {
    jest.useRealTimers()
  }
})

test('a suspended phone does not spend its 3D launch deadline while hidden', () => {
  jest.useFakeTimers()
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  try {
    render(<ComfortProvider><ShadowCheckersUnityBoard state={createInitialBoard()} viewerSlot="player_one" legalMoves={[]} /></ComfortProvider>)
    const frame = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
    act(() => jest.advanceTimersByTime(14_000))
    hidden.mockReturnValue(true)
    fireEvent(document, new Event('visibilitychange'))
    act(() => jest.advanceTimersByTime(105_000))
    hidden.mockReturnValue(false)
    fireEvent(document, new Event('visibilitychange'))
    act(() => jest.advanceTimersByTime(5_000))
    expect(screen.getByTitle('Shadow Checkers 3D board')).toBe(frame)
    act(() => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: frame.contentWindow, data: { version: 1, type: 'ready' } })))
    act(() => jest.advanceTimersByTime(121_000))
    expect(screen.getByTitle('Shadow Checkers 3D board')).toHaveAttribute('data-ready', 'true')
  } finally {
    hidden.mockRestore()
    jest.useRealTimers()
  }
})

test('graphics failure removes the old player and retry sends the latest match state', () => {
  const controls = createRef<ShadowCheckersBoardControls>()
  const state = createInitialBoard()
  const onSelectPiece = jest.fn()
  const props = { state, viewerSlot: 'player_one' as const, legalMoves: [], onSelectPiece }
  const { rerender } = render(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} {...props} /></ComfortProvider>)
  const oldFrame = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  const oldWindow = oldFrame.contentWindow!
  const emit = (source: Window, data: object) => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source, data: { version: 1, ...data } }))
  act(() => { emit(oldWindow, { type: 'ready' }); emit(oldWindow, { type: 'cinematic', busy: true, stage: 'intro' }) })
  expect(screen.getByRole('button', { name: 'Skip room reveal' })).toBeInTheDocument()
  act(() => {
    emit(oldWindow, { type: 'error' })
    emit(oldWindow, { type: 'ready' })
  })
  expect(screen.queryByTitle('Shadow Checkers 3D board')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Skip room reveal' })).not.toBeInTheDocument()
  act(() => controls.current?.openCameraHelp())
  expect(screen.getByRole('button', { name: 'Overhead' })).toBeDisabled()
  const updated = { ...state, pieces: state.pieces.slice(1) }
  rerender(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} {...props} state={updated} /></ComfortProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Retry 3D table' }))
  const newFrame = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  expect(newFrame).not.toBe(oldFrame)
  const post = jest.spyOn(newFrame.contentWindow!, 'postMessage')
  act(() => emit(oldWindow, { type: 'ready' }))
  expect(post).not.toHaveBeenCalled()
  act(() => emit(newFrame.contentWindow!, { type: 'ready' }))
  const snapshot = post.mock.calls.find(call => call[0].type === 'snapshot')![0].value
  expect(snapshot.pieces).toEqual(updated.pieces)
  act(() => emit(oldWindow, { type: 'square', revision: snapshot.revision, row: 5, col: 0 }))
  expect(onSelectPiece).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Overhead' })).toBeEnabled()
})

test('camera gestures are isolated from moves, suppressed during cinematics, and controls are in help', () => {
  const controls = createRef<ShadowCheckersBoardControls>()
  const onSelectPiece = jest.fn()
  render(<ComfortProvider><ShadowCheckersUnityBoard ref={controls} state={createInitialBoard()} legalMoves={[]} onSelectPiece={onSelectPiece}/></ComfortProvider>)
  const iframe=screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  const post=jest.spyOn(iframe.contentWindow!,'postMessage')
  const emit=(data:object)=>act(()=>window.dispatchEvent(new MessageEvent('message',{origin:location.origin,source:iframe.contentWindow,data:{version:1,...data}})))
  emit({type:'ready'})
  const camera=screen.getByRole('group',{name:/Camera: drag/})
  expect(camera).toBeEmptyDOMElement()
  fireEvent.keyDown(camera,{key:'ArrowRight'})
  expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:'cameraGesture',value:{turn:-.04}}),location.origin)
  expect(onSelectPiece).not.toHaveBeenCalled()
  expect(screen.queryByRole('button',{name:'Rotate table left'})).not.toBeInTheDocument()
  expect(screen.queryByRole('button',{name:'Overhead'})).not.toBeInTheDocument()
  emit({type:'cinematic',busy:true,stage:'intro'})
  post.mockClear();fireEvent.keyDown(camera,{key:'ArrowRight'})
  expect(post).not.toHaveBeenCalled()
  emit({type:'cinematic',busy:false,stage:'ready'})
  act(() => controls.current?.openCameraHelp())
  expect(camera).toHaveAttribute('aria-disabled','true')
  fireEvent.click(screen.getByRole('button',{name:'Reset table camera'}))
  expect(post).toHaveBeenLastCalledWith(expect.objectContaining({type:'camera',value:'reset'}),location.origin)
  expect(screen.queryByRole('region',{name:'Camera help panel'})).not.toBeInTheDocument()
})

test.each(['portrait', 'background'] as const)('rejects stale move input while paused by %s and accepts it after resume', reason => {
  const state = createInitialBoard()
  const onSelectMove = jest.fn()
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(reason === 'background')
  const props = { state, viewerSlot: 'player_one' as const, selectedPieceId: 'p1-5-0', legalMoves: getLegalMoves(state, 'player_one', 'p1-5-0'), onSelectMove }
  try {
    const { rerender } = render(<ComfortProvider><ShadowCheckersUnityBoard {...props} paused={reason === 'portrait'} /></ComfortProvider>)
    const iframe = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
    const post = jest.spyOn(iframe.contentWindow!, 'postMessage')
    act(() => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { version: 1, type: 'ready' } })))
    expect(post.mock.calls[0][0]).toMatchObject({ type: 'paused', value: true })
    const snapshot = post.mock.calls.find(call => call[0].type === 'snapshot')![0].value
    const move = () => window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { version: 1, type: 'square', revision: snapshot.revision, row: 4, col: 1 } }))
    act(move)
    expect(onSelectMove).not.toHaveBeenCalled()
    hidden.mockReturnValue(false)
    rerender(<ComfortProvider><ShadowCheckersUnityBoard {...props} paused={false} /></ComfortProvider>)
    act(() => document.dispatchEvent(new Event('visibilitychange')))
    act(move)
    expect(onSelectMove).toHaveBeenCalledTimes(1)
  } finally { hidden.mockRestore() }
})
