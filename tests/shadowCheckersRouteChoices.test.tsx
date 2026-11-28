import React, { createRef } from 'react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ComfortProvider } from '../src/hooks/useComfortPreferences'
import * as checkers from '../src/features/games/shadow-checkers/engine/checkers'
import { getLegalMoves, serializeBoard } from '../src/features/games/shadow-checkers/engine/checkers'
import type { CheckersBoardState, CheckersMove, CheckersPiece } from '../src/features/games/shadow-checkers/engine/types'
import { ShadowCheckersUnityBoard, type ShadowCheckersBoardControls } from '../src/features/games/shadow-checkers/components/ShadowCheckersUnityBoard'
import type { ShadowCheckersBoardProps } from '../src/features/games/shadow-checkers/components/ShadowCheckersBoard'
import { ShadowCheckersSoloScreen } from '../src/features/games/shadow-checkers/ShadowCheckersSoloScreen'
import { ShadowCheckersScreen } from '../src/features/games/shadow-checkers/ShadowCheckersScreen'
import { chooseSquare, makeUnitySnapshot } from '../src/features/games/shadow-checkers/unity/bridge'
import { resolveSquare, routeLabel, squareName } from '../src/features/games/shadow-checkers/routeChoices'
import type { BasicUser, ShadowCheckersMatch } from '../src/lib/supabase'

const mockChooseMove = jest.fn()
const mockUseShadowCheckers = jest.fn()
const mockSubmitMove = jest.fn()

jest.mock('../src/features/games/shared/useLandscapeGate', () => ({ useLandscapeGate: () => false }))
jest.mock('../src/features/games/shadow-checkers/engine/checkersAiClient', () => ({
  chooseShadowCheckersAiMoveAsync: (...args: unknown[]) => mockChooseMove(...args),
  disposeSharedShadowCheckersAiClient: () => undefined,
}))
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'player-one', username: 'player_one', display_name: 'Player One' } }) }))
jest.mock('../src/hooks/useAdminAccess', () => ({ useAdminAccess: () => ({ isAdmin: false }) }))
jest.mock('../src/features/games/shadow-checkers/hooks/useShadowCheckers', () => ({
  useShadowCheckers: (...args: unknown[]) => mockUseShadowCheckers(...args),
}))

type BoardKind = 'unity' | 'accessible'
const BOARDS: BoardKind[] = ['unity', 'accessible']

const man = (id: string, owner: CheckersPiece['owner'], row: number, col: number): CheckersPiece => ({ id, owner, row, col, king: false })

// Silver D2 reaches D6 by B4 (taking C3 and C5) or by F4 (taking E3 and E5).
const FORK: CheckersPiece[] = [
  man('d2', 'player_one', 6, 3),
  man('c3', 'player_two', 5, 2),
  man('c5', 'player_two', 3, 2),
  man('e3', 'player_two', 5, 4),
  man('e5', 'player_two', 3, 4),
]
const D2 = { row: 6, col: 3 }
const D6 = { row: 2, col: 3 }
const VIA_B4 = 'Route 1 of 2: D2 to B4 to D6, capturing C3 and C5'
const VIA_F4 = 'Route 2 of 2: D2 to F4 to D6, capturing E3 and E5'
const ROUTES = [
  { name: VIA_B4, path: [D2, { row: 4, col: 1 }, D6], survivors: ['E3', 'E5'] },
  { name: VIA_F4, path: [D2, { row: 4, col: 5 }, D6], survivors: ['C3', 'C5'] },
]

function forkState(): CheckersBoardState {
  return { ...checkers.createInitialBoard(), pieces: FORK.map(piece => ({ ...piece })) }
}

// Drives whichever renderer is mounted the way a player does: the 3D board
// through its frame's square messages, the accessible board through its buttons.
function unityRig() {
  const iframe = screen.getByTitle('Shadow Checkers 3D board') as HTMLIFrameElement
  const post = jest.spyOn(iframe.contentWindow!, 'postMessage')
  const emit = (data: object) => act(() => {
    window.dispatchEvent(new MessageEvent('message', { origin: location.origin, source: iframe.contentWindow, data: { version: 1, ...data } }))
  })
  emit({ type: 'ready' })
  const snapshot = () => post.mock.calls.filter(call => (call[0] as { type: string }).type === 'snapshot').slice(-1)[0][0].value
  return {
    snapshot,
    // The frame can only tap a table it has been sent. Snapshots are posted
    // after React commits, so after an update made outside a tap (a server
    // refusal) wait until the frame holds the re-enabled table.
    acceptingInput: () => waitFor(() => expect(snapshot().disabled).toBe(false)),
    tap: (row: number, col: number) => emit({ type: 'square', revision: snapshot().revision, row, col }),
    squares: (owner: CheckersPiece['owner']) => (snapshot().pieces as CheckersPiece[]).filter(piece => piece.owner === owner).map(squareName).sort(),
  }
}

function accessibleSquare(row: number, col: number) {
  const square = document.querySelector<HTMLButtonElement>(`[data-checkers-square="${row}-${col}"]`)
  if (!square) throw new Error(`Missing accessible square ${row}-${col}`)
  return square
}

function accessibleRig() {
  return {
    acceptingInput: () => waitFor(() => expect(accessibleSquare(D2.row, D2.col)).toBeEnabled()),
    tap: (row: number, col: number) => { fireEvent.click(accessibleSquare(row, col)) },
    squares: (owner: CheckersPiece['owner']) => Array.from(document.querySelectorAll<HTMLElement>('[data-checkers-piece-id]'))
      .map(square => square.getAttribute('aria-label') ?? '')
      .filter(label => label.startsWith(owner === 'player_one' ? 'Silver' : 'Black'))
      .map(label => label.split(', ')[1])
      .sort(),
  }
}

const chooser = () => screen.queryByRole('dialog', { name: 'Choose a capture route' })

// The chooser is on screen, and usable, as soon as the tap has been handled.
function openChooser() {
  return screen.getByRole('dialog', { name: 'Choose a capture route' })
}

function renderBoard(board: BoardKind, overrides: Partial<React.ComponentProps<typeof ShadowCheckersUnityBoard>> = {}) {
  const controls = createRef<ShadowCheckersBoardControls>()
  const state = overrides.state ?? forkState()
  const props = { state, viewerSlot: 'player_one' as const, legalMoves: getLegalMoves(state, state.turn), onSelectMove: jest.fn(), onSelectPiece: jest.fn(), ...overrides }
  const ui = (next: typeof props) => <ComfortProvider><ShadowCheckersUnityBoard ref={controls} {...next} /></ComfortProvider>
  const view = render(ui(props))
  let rig: { tap: (row: number, col: number) => void }
  if (board === 'unity') rig = unityRig()
  else {
    act(() => controls.current?.toggleAccessibleBoard())
    rig = accessibleRig()
  }
  return { props, rig, rerender: (patch: Partial<typeof props>) => view.rerender(ui({ ...props, ...patch })) }
}

beforeEach(() => {
  mockChooseMove.mockReset()
  mockChooseMove.mockImplementation(() => new Promise(() => {}))
  mockSubmitMove.mockReset()
  mockUseShadowCheckers.mockReset()
})

describe('resolving a tapped square', () => {
  test('one piece with two capture routes to one square is a choice, in engine order', () => {
    const moves = getLegalMoves(forkState(), 'player_one')
    expect(moves.map(move => move.path)).toEqual(ROUTES.map(route => route.path))
    const resolution = resolveSquare(moves, D6)
    expect(resolution).toEqual({ kind: 'choice', routes: moves })
    expect(moves.map((move, index) => routeLabel(move, index, moves.length))).toEqual([VIA_B4, VIA_F4])
    expect(resolveSquare(moves, { row: 4, col: 1 })).toEqual({ kind: 'none' })
  })

  test('routes that end apart, or take the same pieces, stay one-tap moves', () => {
    const split = { ...checkers.createInitialBoard(), pieces: [man('f2', 'player_one', 6, 5), man('e3', 'player_two', 5, 4), man('c5', 'player_two', 3, 2), man('e5', 'player_two', 3, 4)] }
    const splitMoves = getLegalMoves(split, 'player_one')
    expect(splitMoves).toHaveLength(2)
    splitMoves.forEach(move => expect(resolveSquare(splitMoves, move.path[move.path.length - 1])).toEqual({ kind: 'move', move }))

    // A king circling back either way round removes the same four pieces.
    const loop = { ...checkers.createInitialBoard(), pieces: [{ ...man('king', 'player_one', 5, 2), king: true }, ...[[4, 3], [2, 3], [2, 1], [4, 1]].map(([row, col], index) => man(`enemy-${index}`, 'player_two', row, col))] }
    const loopMoves = getLegalMoves(loop, 'player_one')
    expect(loopMoves.length).toBeGreaterThan(1)
    expect(resolveSquare(loopMoves, { row: 5, col: 2 })).toEqual({ kind: 'move', move: loopMoves[0] })
  })

  test('a landing shared by different pieces is never turned into a route choice', () => {
    const opening = checkers.createInitialBoard()
    const moves = getLegalMoves(opening, 'player_one')
    const resolution = resolveSquare(moves, { row: 4, col: 1 })
    expect(resolution.kind).toBe('move')
  })

  test('the bridge asks instead of committing, and marks the landing once', () => {
    const state = forkState()
    const props: ShadowCheckersBoardProps = { state, viewerSlot: 'player_one', legalMoves: getLegalMoves(state, 'player_one'), onSelectMove: jest.fn(), onSelectPiece: jest.fn(), onChooseRoute: jest.fn() }
    expect(chooseSquare(props, D6)).toBe('choice')
    expect(props.onChooseRoute).toHaveBeenCalledTimes(1)
    expect(props.onChooseRoute).toHaveBeenCalledWith(props.legalMoves, D6)
    expect(chooseSquare({ ...props, onChooseRoute: undefined }, D6)).toBe('ignored')
    for (const patch of [{ disabled: true }, { viewerSlot: 'spectator' as const }, { state: { ...state, winner: 'player_two' as const } }]) {
      expect(chooseSquare({ ...props, ...patch }, D6)).toBe('ignored')
    }
    expect(props.onChooseRoute).toHaveBeenCalledTimes(1)
    expect(props.onSelectMove).not.toHaveBeenCalled()
    expect(makeUnitySnapshot(props, 'r1', false, false).destinations).toEqual([D6])
  })
})

describe('route chooser on the shared board', () => {
  test.each(BOARDS.flatMap(board => [0, 1].map(index => [board, index] as [BoardKind, number])))(
    'the %s board submits exactly the offered move for route %i, once',
    (board, index) => {
      const { props, rig } = renderBoard(board)
      rig.tap(D6.row, D6.col)
      expect(props.onSelectMove).not.toHaveBeenCalled()
      openChooser()
      expect(screen.getByRole('button', { name: VIA_B4 })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: VIA_F4 })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()

      const route = screen.getByRole('button', { name: ROUTES[index].name })
      act(() => { route.click(); route.click() })
      expect(props.onSelectMove).toHaveBeenCalledTimes(1)
      expect((props.onSelectMove as jest.Mock).mock.calls[0][0]).toBe(props.legalMoves[index])
      expect(chooser()).not.toBeInTheDocument()
    },
  )

  test.each(BOARDS)('a route tapped the moment the chooser reopens is played on the %s board', board => {
    jest.useFakeTimers()
    try {
      const { props, rig } = renderBoard(board)
      // Tap, cancel, reopen and choose with no time passing in between.
      rig.tap(D6.row, D6.col)
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(chooser()).not.toBeInTheDocument()
      rig.tap(D6.row, D6.col)
      fireEvent.click(screen.getByRole('button', { name: VIA_B4 }))
      expect((props.onSelectMove as jest.Mock).mock.calls).toEqual([[props.legalMoves[0]]])
      expect(chooser()).not.toBeInTheDocument()
    } finally { jest.useRealTimers() }
  })

  test('a route answers the keyboard at once, and the backdrop cancels', () => {
    const { props, rig } = renderBoard('accessible')
    rig.tap(D6.row, D6.col)
    fireEvent.click(document.querySelector('[data-checkers-route-choice]')!)
    expect(chooser()).not.toBeInTheDocument()
    expect(props.onSelectMove).not.toHaveBeenCalled()

    rig.tap(D6.row, D6.col)
    const route = screen.getByRole('button', { name: VIA_F4 })
    route.focus()
    expect(route).toHaveFocus()
    // Enter and Space on a native button arrive as its click.
    fireEvent.click(route)
    expect((props.onSelectMove as jest.Mock).mock.calls).toEqual([[props.legalMoves[1]]])
  })

  test.each(BOARDS)('a refused route stays open for a retry on the %s board', board => {
    const onSelectMove = jest.fn<void | boolean, [CheckersMove]>().mockReturnValueOnce(false)
    const { props, rig } = renderBoard(board, { onSelectMove })
    rig.tap(D6.row, D6.col)
    openChooser()
    fireEvent.click(screen.getByRole('button', { name: VIA_F4 }))
    expect(onSelectMove).toHaveBeenCalledTimes(1)
    expect(chooser()).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('That route was not played')

    fireEvent.click(screen.getByRole('button', { name: VIA_F4 }))
    expect(onSelectMove).toHaveBeenCalledTimes(2)
    expect(onSelectMove.mock.calls[1][0]).toBe(props.legalMoves[1])
    expect(chooser()).not.toBeInTheDocument()
  })

  test.each(BOARDS)('Cancel leaves the position alone and the question can be asked again on the %s board', board => {
    const { props, rig } = renderBoard(board)
    rig.tap(D6.row, D6.col)
    openChooser()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(chooser()).not.toBeInTheDocument()
    expect(props.onSelectMove).not.toHaveBeenCalled()
    rig.tap(D6.row, D6.col)
    openChooser()
    fireEvent.click(screen.getByRole('button', { name: VIA_B4 }))
    expect((props.onSelectMove as jest.Mock).mock.calls).toEqual([[props.legalMoves[0]]])
  })

  test.each(BOARDS)('a disabled turn or a changed offer withdraws the question for good on the %s board', board => {
    const { props, rig, rerender } = renderBoard(board)
    rig.tap(D6.row, D6.col)
    openChooser()
    rerender({ disabled: true })
    expect(chooser()).not.toBeInTheDocument()
    rerender({ disabled: false })
    expect(chooser()).not.toBeInTheDocument()

    rig.tap(D6.row, D6.col)
    openChooser()
    // The host now offers a single route: the old question no longer applies.
    rerender({ legalMoves: props.legalMoves.slice(1) })
    expect(chooser()).not.toBeInTheDocument()
    expect(props.onSelectMove).not.toHaveBeenCalled()
  })

  test.each(BOARDS.flatMap(board => [{ viewerSlot: 'spectator' as const }, { disabled: true }, { paused: true }].map(patch => [board, patch] as [BoardKind, object])))(
    'the %s board opens no chooser when input is blocked: %j',
    (board, patch) => {
      const { props, rig } = renderBoard(board, patch)
      rig.tap(D6.row, D6.col)
      expect(chooser()).not.toBeInTheDocument()
      expect(props.onSelectMove).not.toHaveBeenCalled()
    },
  )

  test('the 3D board ignores other squares while the question is open', () => {
    const { props, rig } = renderBoard('unity')
    rig.tap(D6.row, D6.col)
    openChooser()
    rig.tap(D2.row, D2.col)
    expect(props.onSelectPiece).not.toHaveBeenCalled()
    expect(chooser()).toBeInTheDocument()
  })

  test('keyboard: the landing names a choice, focus is held, and Escape returns to the square', async () => {
    const { props } = renderBoard('accessible')
    const landing = accessibleSquare(D6.row, D6.col)
    expect(landing).toHaveAccessibleName('Choose 1 of 2 capture routes from D2 to D6')
    expect(landing).toHaveAttribute('aria-haspopup', 'dialog')
    landing.focus()
    fireEvent.click(landing)
    const dialog = openChooser()
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)).toHaveTextContent('D2 can reach D6 by 2 routes.')
    const cancel = screen.getByRole('button', { name: 'Cancel' })
    await waitFor(() => expect(cancel).toHaveFocus())

    const last = screen.getByRole('button', { name: VIA_F4 })
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(cancel).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
    expect(last).toHaveFocus()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(chooser()).not.toBeInTheDocument()
    expect(landing).toHaveFocus()
    expect(props.onSelectMove).not.toHaveBeenCalled()
  })

  test('with the piece selected the landing still names a choice, without repeating the origin', () => {
    renderBoard('accessible', { selectedPieceId: 'd2' })
    expect(accessibleSquare(D6.row, D6.col)).toHaveAccessibleName('Choose 1 of 2 capture routes to D6')
  })

  test.each(BOARDS)('Black is offered both of its routes from the far side on the %s board', board => {
    // The same fork turned round: Black E7 reaches E3 by C5 or by G5.
    const state: CheckersBoardState = {
      ...checkers.createInitialBoard(),
      turn: 'player_two',
      pieces: [man('e7', 'player_two', 1, 4), man('d6', 'player_one', 2, 3), man('d4', 'player_one', 4, 3), man('f6', 'player_one', 2, 5), man('f4', 'player_one', 4, 5)],
    }
    const { props, rig } = renderBoard(board, { state, viewerSlot: 'player_two' })
    expect(props.legalMoves).toHaveLength(2)
    rig.tap(5, 4)
    openChooser()
    const names = props.legalMoves.map((move, index) => routeLabel(move, index, 2))
    expect(new Set(names).size).toBe(2)
    names.forEach(name => expect(name).toMatch(/^Route [12] of 2: E7 to (C5|G5) to E3, capturing [DF]6 and [DF]4$/))
    names.forEach(name => expect(screen.getByRole('button', { name })).toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: names[1] }))
    expect((props.onSelectMove as jest.Mock).mock.calls).toEqual([[props.legalMoves[1]]])
  })
})

describe('solo game', () => {
  function renderSolo(board: BoardKind) {
    const initial = jest.spyOn(checkers, 'createInitialBoard').mockReturnValue(forkState())
    try {
      render(<ComfortProvider><ShadowCheckersSoloScreen difficulty="casual" onLeaveMode={jest.fn()} /></ComfortProvider>)
    } finally { initial.mockRestore() }
    if (board === 'unity') return unityRig()
    fireEvent.click(screen.getByRole('button', { name: /open solo game menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /toggle accessible board/i }))
    return accessibleRig()
  }

  test.each(BOARDS.flatMap(board => ROUTES.map(route => [board, route.name, route.survivors] as [BoardKind, string, string[]])))(
    'on the %s board, "%s" leaves Black on %j',
    (board, name, survivors) => {
      const rig = renderSolo(board)
      // A quick tap of the landing, with no piece selected, still asks.
      rig.tap(D6.row, D6.col)
      openChooser()
      expect(rig.squares('player_two')).toEqual(['C3', 'C5', 'E3', 'E5'])

      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(chooser()).not.toBeInTheDocument()
      expect(rig.squares('player_two')).toEqual(['C3', 'C5', 'E3', 'E5'])
      expect(rig.squares('player_one')).toEqual(['D2'])

      // Selecting the piece first leads to the same question.
      rig.tap(D2.row, D2.col)
      rig.tap(D6.row, D6.col)
      openChooser()
      fireEvent.click(screen.getByRole('button', { name }))
      expect(chooser()).not.toBeInTheDocument()
      expect(rig.squares('player_two')).toEqual(survivors)
      expect(rig.squares('player_one')).toEqual(['D6'])
      expect(screen.getByRole('status')).toHaveTextContent(/computer move|is thinking/i)
    },
  )
})

describe('match game', () => {
  const playerOne = {
    id: 'player-one', username: 'player_one', display_name: 'Player One', avatar_url: '', avatar_thumbnail_url: '', color: '#d7aa46', status: 'online',
    admin_role: null, checkers_crown: false, war_sword: false, shadow_pin_gold_pin: false, presence_visibility: 'tracked', dm_discoverable: true,
  } satisfies BasicUser
  const playerTwo = { ...playerOne, id: 'player-two', username: 'player_two', display_name: 'Player Two' } satisfies BasicUser
  const activeMatch: ShadowCheckersMatch = {
    id: 'match-1', session_id: 'session-1', status: 'active', player_one_id: 'player-one', player_two_id: 'player-two',
    player_one_character_key: 'raven', player_two_character_key: 'ember', board_skin: 'classic', current_turn_user_id: 'player-one',
    board_state: serializeBoard(forkState()) as unknown as Record<string, unknown>, move_count: 0, winner_id: null, loser_id: null, win_reason: null,
    created_at: '2026-05-19T00:00:00.000Z', updated_at: '2026-05-19T00:00:00.000Z', completed_at: null, cancelled_at: null,
    player_one: playerOne, player_two: playerTwo, winner: null, loser: null,
  }

  function renderMatch(board: BoardKind) {
    mockUseShadowCheckers.mockReturnValue({
      sessions: [], matches: [activeMatch], activeMatch, queue: [], myQueuedSessionIds: [], moves: [], chat: [], leaderboard: [],
      selectedMatchId: activeMatch.id, loading: false, busy: null, error: null,
      actions: {
        create: jest.fn(), join: jest.fn(), submitMove: mockSubmitMove, resign: jest.fn(), cancel: jest.fn(), queue: jest.fn(),
        leaveQueue: jest.fn(), rematch: jest.fn(), nextChallenger: jest.fn(), postChat: jest.fn(), selectMatch: jest.fn(),
      },
    })
    render(<ComfortProvider><ShadowCheckersScreen /></ComfortProvider>)
    if (board === 'unity') return unityRig()
    fireEvent.click(screen.getByRole('button', { name: /open shadow checkers menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /toggle accessible board/i }))
    return accessibleRig()
  }

  test.each(BOARDS.flatMap(board => ROUTES.map(route => [board, route.name, route.path] as [BoardKind, string, typeof route.path])))(
    'on the %s board, "%s" is sent to the server once with its own path',
    (board, name, path) => {
      mockSubmitMove.mockImplementation(() => new Promise(() => {}))
      const rig = renderMatch(board)
      rig.tap(D2.row, D2.col)
      rig.tap(D6.row, D6.col)
      expect(mockSubmitMove).not.toHaveBeenCalled()
      openChooser()
      const route = screen.getByRole('button', { name })
      act(() => { route.click(); route.click() })
      expect(mockSubmitMove).toHaveBeenCalledTimes(1)
      expect(mockSubmitMove).toHaveBeenCalledWith('match-1', 'd2', path)
      expect(chooser()).not.toBeInTheDocument()
    },
  )

  test.each(BOARDS)('after the server refuses a route, the %s board asks again and sends the new answer', async board => {
    mockSubmitMove.mockRejectedValueOnce(new Error('illegal move')).mockImplementation(() => new Promise(() => {}))
    const rig = renderMatch(board)
    rig.tap(D2.row, D2.col)
    rig.tap(D6.row, D6.col)
    openChooser()
    fireEvent.click(screen.getByRole('button', { name: VIA_B4 }))
    expect(await screen.findByText('That move is not legal.')).toBeInTheDocument()
    expect(mockSubmitMove).toHaveBeenCalledTimes(1)
    expect(chooser()).not.toBeInTheDocument()

    await rig.acceptingInput()
    rig.tap(D2.row, D2.col)
    rig.tap(D6.row, D6.col)
    openChooser()
    fireEvent.click(screen.getByRole('button', { name: VIA_F4 }))
    expect(mockSubmitMove).toHaveBeenCalledTimes(2)
    expect(mockSubmitMove).toHaveBeenLastCalledWith('match-1', 'd2', ROUTES[1].path)
  })
})
