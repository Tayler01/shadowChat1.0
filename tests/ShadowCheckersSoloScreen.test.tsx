import React from 'react'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { ComfortProvider } from '../src/hooks/useComfortPreferences'
import { ShadowCheckersExperience } from '../src/features/games/shadow-checkers/ShadowCheckersExperience'
import { getLegalMoves } from '../src/features/games/shadow-checkers/engine/checkers'
import * as checkers from '../src/features/games/shadow-checkers/engine/checkers'
import type { ShadowCheckersAiChoice } from '../src/features/games/shadow-checkers/engine/checkersAi'
import type { CheckersBoardState } from '../src/features/games/shadow-checkers/engine/types'
import { ShadowCheckersSoloScreen } from '../src/features/games/shadow-checkers/ShadowCheckersSoloScreen'
import { chooseSquare } from '../src/features/games/shadow-checkers/unity/bridge'

const mockChooseMove = jest.fn<Promise<ShadowCheckersAiChoice | null>, [CheckersBoardState, { signal?: AbortSignal }]>()
const mockDispose = jest.fn()
// Latest props the solo host handed to its board: the shared contract that
// both the Unity bridge and the accessible board consume.
const mockBoard: { props: any } = { props: null }

// A turnable phone: tests flip `portrait` through rotate() and every mounted
// gate re-renders, the way the real hook reacts to a viewport change.
const mockGate = { portrait: false, listeners: new Set<() => void>() }

jest.mock('../src/features/games/shared/useLandscapeGate', () => ({
  useLandscapeGate: () => React.useSyncExternalStore(
    (listener: () => void) => { mockGate.listeners.add(listener); return () => { mockGate.listeners.delete(listener) } },
    () => mockGate.portrait,
  ),
}))
jest.mock('../src/features/games/shadow-checkers/engine/checkersAiClient', () => ({
  chooseShadowCheckersAiMoveAsync: (state: CheckersBoardState, options: { signal?: AbortSignal }) => mockChooseMove(state, options),
  disposeSharedShadowCheckersAiClient: () => mockDispose(),
}))
jest.mock('../src/features/games/shadow-checkers/components/ShadowCheckersUnityBoard', () => ({
  ShadowCheckersUnityBoard: React.forwardRef(function MockBoard(props: any, ref) {
    React.useImperativeHandle(ref, () => ({ openCameraHelp: jest.fn(), toggleAccessibleBoard: jest.fn(), resetCamera: jest.fn() }))
    const firstHumanPiece = props.state.pieces.find((piece: { owner: string }) => piece.owner === 'player_one')
    const { ShadowCheckersBoard } = jest.requireActual('../src/features/games/shadow-checkers/components/ShadowCheckersBoard')
    const { fill: _fill, paused: _paused, masterSoundEnabled: _sound, onPresentationComplete: _presented, ...boardProps } = props
    React.useLayoutEffect(() => { mockBoard.props = props })
    return <div data-testid="solo-board" data-move-number={props.state.moveNumber} data-turn={props.state.turn} data-selected={props.selectedPieceId ?? ''} data-helpers={props.helperMoves.length}>
      {props.state.pieces.filter((piece: { owner: string }) => piece.owner === 'player_one').map((piece: { id: string }) => <button key={piece.id} onClick={() => props.onSelectPiece(piece)}>Select {piece.id}</button>)}
      <button type="button" onClick={() => props.onSelectPiece(firstHumanPiece)}>Select first piece</button>
      <button type="button" disabled={!props.legalMoves.length} onClick={() => props.onSelectMove(props.legalMoves[0])}>Make first move</button>
      <button type="button" onClick={() => props.onPresentationComplete(props.state)}>Present board</button>
      {/* The real accessible board, fed exactly what the host gives the Unity board. */}
      <div data-testid="accessible-board"><ShadowCheckersBoard {...boardProps} boardSkin="classic" /></div>
    </div>
  }),
}))

function renderSolo(overrides: Partial<React.ComponentProps<typeof ShadowCheckersSoloScreen>> = {}) {
  return render(<ComfortProvider><ShadowCheckersSoloScreen difficulty="casual" onLeaveMode={jest.fn()} {...overrides} /></ComfortProvider>)
}

type BoardKind = 'unity' | 'accessible'
const BOARDS: BoardKind[] = ['unity', 'accessible']

function accessibleSquare(row: number, col: number) {
  const square = screen.getByTestId('accessible-board').querySelector<HTMLButtonElement>(`[data-checkers-square="${row}-${col}"]`)
  if (!square) throw new Error(`Missing accessible square ${row}-${col}`)
  return square
}

// Taps a square the way each renderer does: Unity through the bridge's
// chooseSquare with the host's props, the accessible board through its button.
function tap(board: BoardKind, row: number, col: number) {
  if (board === 'accessible') {
    fireEvent.click(accessibleSquare(row, col))
    return undefined
  }
  let result: ReturnType<typeof chooseSquare> | undefined
  act(() => { result = chooseSquare(mockBoard.props, { row, col }) })
  return result
}

function pieceIdAt(row: number, col: number): string | undefined {
  return mockBoard.props.state.pieces.find((piece: { row: number; col: number }) => piece.row === row && piece.col === col)?.id
}

function expectUntouched(before: CheckersBoardState) {
  const board = screen.getByTestId('solo-board')
  expect(mockBoard.props.state).toBe(before)
  expect(mockBoard.props.state.pieces).toEqual(before.pieces)
  expect(mockBoard.props.state.moveHistory).toHaveLength(0)
  expect(board).toHaveAttribute('data-move-number', '0')
  expect(board).toHaveAttribute('data-turn', 'player_one')
  expect(board).toHaveAttribute('data-selected', '')
}

function rotate(portrait: boolean) {
  act(() => {
    mockGate.portrait = portrait
    mockGate.listeners.forEach(listener => listener())
  })
}

function withPosition(pieces: CheckersBoardState['pieces'], run: () => void) {
  const initial = jest.spyOn(checkers, 'createInitialBoard').mockReturnValue({ ...checkers.createInitialBoard(), pieces })
  try { run() } finally { initial.mockRestore() }
}

describe('Shadow Checkers solo game', () => {
  beforeEach(() => {
    mockChooseMove.mockReset()
    mockDispose.mockReset()
    mockBoard.props = null
    mockGate.portrait = false
  })

  describe('destinations shared by several pieces', () => {
    test.each(BOARDS)('a bare tap of opening (4,1) changes nothing on the %s board', board => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      const snapshot = JSON.parse(JSON.stringify(before))

      // The host never offers the shared square, so neither board can resolve it to a piece.
      expect(mockBoard.props.legalMoves.some((move: { path: Array<{ row: number; col: number }> }) => {
        const end = move.path[move.path.length - 1]
        return end.row === 4 && end.col === 1
      })).toBe(false)
      if (board === 'accessible') expect(accessibleSquare(4, 1)).toBeDisabled()

      const result = tap(board, 4, 1)
      if (board === 'unity') expect(result).toBe('ignored')
      expectUntouched(before)
      expect(JSON.parse(JSON.stringify(mockBoard.props.state))).toEqual(snapshot)
      expect(mockChooseMove).not.toHaveBeenCalled()
    })

    test.each(BOARDS.flatMap(board => [[board, 0, 2], [board, 2, 0]] as Array<[BoardKind, number, number]>))(
      'on the %s board, selecting (5,%i) then tapping (4,1) moves only that piece',
      async (board, originCol, otherCol) => {
        mockChooseMove.mockImplementation(() => new Promise(() => {}))
        renderSolo()
        const origin = `p1-5-${originCol}`
        const other = `p1-5-${otherCol}`

        const selected = tap(board, 5, originCol)
        if (board === 'unity') expect(selected).toBe('piece')
        expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', origin)
        expect(mockBoard.props.legalMoves.every((move: { pieceId: string }) => move.pieceId === origin)).toBe(true)

        const moved = tap(board, 4, 1)
        if (board === 'unity') expect(moved).toBe('move')
        const state: CheckersBoardState = mockBoard.props.state
        expect(pieceIdAt(4, 1)).toBe(origin)
        expect(pieceIdAt(5, originCol)).toBeUndefined()
        expect(pieceIdAt(5, otherCol)).toBe(other)
        expect(state.pieces).toHaveLength(24)
        expect(state.moveNumber).toBe(1)
        expect(state.turn).toBe('player_two')
        expect(state.moveHistory).toHaveLength(1)
        expect(state.moveHistory[0]).toMatchObject({ pieceId: origin, player: 'player_one', path: [{ row: 5, col: originCol }, { row: 4, col: 1 }], captures: [] })
        expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', '')

        // The AI handoff still waits for the presentation, then starts once.
        expect(mockChooseMove).not.toHaveBeenCalled()
        fireEvent.click(screen.getByRole('button', { name: /present board/i }))
        await waitFor(() => expect(mockChooseMove).toHaveBeenCalledTimes(1))
        expect(mockChooseMove.mock.calls[0][0]).toBe(state)
      },
    )

    test.each(BOARDS)('on the %s board, switching the selected origin switches which piece moves', board => {
      renderSolo()
      tap(board, 5, 0)
      tap(board, 5, 2)
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', 'p1-5-2')
      tap(board, 4, 1)
      expect(pieceIdAt(4, 1)).toBe('p1-5-2')
      expect(pieceIdAt(5, 0)).toBe('p1-5-0')
    })

    test.each(BOARDS)('on the %s board, deselecting the origin makes the shared square inert again', board => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      tap(board, 5, 0)
      tap(board, 5, 0)
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', '')
      const result = tap(board, 4, 1)
      if (board === 'unity') expect(result).toBe('ignored')
      expectUntouched(before)
    })

    test.each(BOARDS)('a quick tap of a destination only one piece can reach still moves on the %s board', board => {
      renderSolo()
      const result = tap(board, 4, 7)
      if (board === 'unity') expect(result).toBe('move')
      const state: CheckersBoardState = mockBoard.props.state
      expect(pieceIdAt(4, 7)).toBe('p1-5-6')
      expect(pieceIdAt(5, 6)).toBeUndefined()
      expect(state.moveNumber).toBe(1)
      expect(state.turn).toBe('player_two')
      expect(state.moveHistory[0]).toMatchObject({ pieceId: 'p1-5-6' })
    })

    test.each(BOARDS)('two forced captures landing on one square wait for an origin on the %s board', board => {
      withPosition([
        { id: 'left', owner: 'player_one', row: 5, col: 0, king: false },
        { id: 'right', owner: 'player_one', row: 5, col: 4, king: false },
        { id: 'left-victim', owner: 'player_two', row: 4, col: 1, king: false },
        { id: 'right-victim', owner: 'player_two', row: 4, col: 3, king: false },
        { id: 'far', owner: 'player_two', row: 0, col: 7, king: false },
      ], () => {
        renderSolo()
        const before: CheckersBoardState = mockBoard.props.state
        const result = tap(board, 3, 2)
        if (board === 'unity') expect(result).toBe('ignored')
        expectUntouched(before)

        tap(board, 5, 4)
        expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', 'right')
        tap(board, 3, 2)
        const state: CheckersBoardState = mockBoard.props.state
        expect(pieceIdAt(3, 2)).toBe('right')
        expect(pieceIdAt(5, 0)).toBe('left')
        expect(pieceIdAt(4, 3)).toBeUndefined()
        expect(pieceIdAt(4, 1)).toBe('left-victim')
        expect(state.moveHistory[0]).toMatchObject({ pieceId: 'right', captures: [{ row: 4, col: 3 }] })
        expect(state.stats.player_one.captures).toBe(1)
        expect(state.turn).toBe('player_two')
      })
    })

    test.each(BOARDS)('a lone forced capture stays a quick tap and bars quiet moves on the %s board', board => {
      withPosition([
        { id: 'jump', owner: 'player_one', row: 5, col: 0, king: false },
        { id: 'bystander', owner: 'player_one', row: 5, col: 6, king: false },
        { id: 'victim', owner: 'player_two', row: 4, col: 1, king: false },
        { id: 'far', owner: 'player_two', row: 0, col: 7, king: false },
      ], () => {
        renderSolo()
        const before: CheckersBoardState = mockBoard.props.state
        // The bystander's quiet move is illegal while a capture is available.
        if (board === 'accessible') expect(accessibleSquare(4, 7)).toBeDisabled()
        const quiet = tap(board, 4, 7)
        if (board === 'unity') expect(quiet).toBe('ignored')
        expectUntouched(before)

        const result = tap(board, 3, 2)
        if (board === 'unity') expect(result).toBe('move')
        const state: CheckersBoardState = mockBoard.props.state
        expect(pieceIdAt(3, 2)).toBe('jump')
        expect(pieceIdAt(4, 1)).toBeUndefined()
        expect(pieceIdAt(5, 6)).toBe('bystander')
        expect(state.moveHistory[0]).toMatchObject({ pieceId: 'jump', captures: [{ row: 4, col: 1 }] })
      })
    })

    test('the host callback itself refuses an ambiguous or mismatched move', () => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      const toSharedSquare = getLegalMoves(before, 'player_one').filter(move => {
        const end = move.path[move.path.length - 1]
        return end.row === 4 && end.col === 1
      })
      expect(toSharedSquare.map(move => move.pieceId).sort()).toEqual(['p1-5-0', 'p1-5-2'])
      const fromLeft = toSharedSquare.find(move => move.pieceId === 'p1-5-0')!
      const fromRight = toSharedSquare.find(move => move.pieceId === 'p1-5-2')!

      // No origin selected: either candidate is refused, whichever a board might pick.
      for (const move of [fromLeft, fromRight]) {
        let accepted: unknown
        act(() => { accepted = mockBoard.props.onSelectMove(move) })
        expect(accepted).toBe(false)
        expectUntouched(before)
      }

      // Origin selected: a move for a different piece is refused, the selected piece's is applied.
      tap('unity', 5, 2)
      let mismatched: unknown
      act(() => { mismatched = mockBoard.props.onSelectMove(fromLeft) })
      expect(mismatched).toBe(false)
      expect(mockBoard.props.state).toBe(before)
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', 'p1-5-2')

      let matched: unknown
      act(() => { matched = mockBoard.props.onSelectMove(fromRight) })
      expect(matched).not.toBe(false)
      expect(pieceIdAt(4, 1)).toBe('p1-5-2')
      expect(pieceIdAt(5, 0)).toBe('p1-5-0')
      expect(mockBoard.props.state.moveNumber).toBe(1)
    })
  })

  describe('move feedback in the status pill', () => {
    const HINT_MS = 2600
    const pill = () => screen.getByRole('status')

    beforeEach(() => { jest.useFakeTimers() })
    afterEach(() => { jest.useRealTimers() })

    test.each(BOARDS)('a blocked piece is explained, then the turn prompt returns, on the %s board', board => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      expect(pill()).toHaveTextContent('Your move · Silver')

      const result = tap(board, 7, 0)
      if (board === 'unity') expect(result).toBe('piece')
      expect(pill()).toHaveTextContent('That piece has no move')
      expectUntouched(before)

      act(() => { jest.advanceTimersByTime(HINT_MS - 1) })
      expect(pill()).toHaveTextContent('That piece has no move')
      act(() => { jest.advanceTimersByTime(1) })
      expect(pill()).toHaveTextContent('Your move · Silver')
    })

    test.each(BOARDS)('a required capture is named for a barred piece and a wrong landing on the %s board', board => {
      withPosition([
        { id: 'jump', owner: 'player_one', row: 5, col: 0, king: false },
        { id: 'bystander', owner: 'player_one', row: 5, col: 6, king: false },
        { id: 'victim', owner: 'player_two', row: 4, col: 1, king: false },
        { id: 'far', owner: 'player_two', row: 0, col: 7, king: false },
      ], () => {
        renderSolo()
        const before: CheckersBoardState = mockBoard.props.state
        const soloBoard = screen.getByTestId('solo-board')
        expect(pill()).toHaveTextContent('Your move · Capture required')

        tap(board, 5, 6)
        expect(pill()).toHaveTextContent('Capture required · use another piece')
        expect(soloBoard).toHaveAttribute('data-helpers', '1')
        expectUntouched(before)

        // A valid selection clears the hint at once, without waiting for the timer.
        tap(board, 5, 0)
        expect(soloBoard).toHaveAttribute('data-selected', 'jump')
        expect(pill()).toHaveTextContent('Your move · Capture required')

        const wrong = tap(board, 4, 7)
        if (board === 'unity') expect(wrong).toBe('invalid')
        expect(pill()).toHaveTextContent('Capture required · that piece must jump')
        expect(soloBoard).toHaveAttribute('data-selected', 'jump')
        expect(mockBoard.props.state).toBe(before)

        // The capture still goes through, and the hint leaves with the position.
        const moved = tap(board, 3, 2)
        if (board === 'unity') expect(moved).toBe('move')
        expect(pieceIdAt(3, 2)).toBe('jump')
        expect(pill()).toHaveTextContent('Computer move · Black')
        act(() => { jest.advanceTimersByTime(HINT_MS) })
        expect(pill()).toHaveTextContent('Computer move · Black')
      })
    })

    test.each(BOARDS)('a wrong landing keeps the selection and is explained on the %s board', board => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      tap(board, 5, 0)
      const wrong = tap(board, 3, 2)
      if (board === 'unity') expect(wrong).toBe('invalid')
      expect(pill()).toHaveTextContent('That piece cannot land there')
      expect(pill()).toHaveAttribute('data-table-hint', 'true')
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', 'p1-5-0')
      expect(mockBoard.props.state).toBe(before)

      // An opposing piece is not a landing square either.
      expect(pieceIdAt(2, 1)).toBeDefined()
      tap(board, 2, 1)
      expect(pill()).toHaveTextContent('That piece cannot land there')
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', 'p1-5-0')

      tap(board, 4, 1)
      expect(pieceIdAt(4, 1)).toBe('p1-5-0')
      expect(pill()).not.toHaveAttribute('data-table-hint')
      expect(pill()).toHaveTextContent('Computer move · Black')
    })

    test.each(BOARDS)('tapping an opposing piece with nothing selected asks for a Silver piece on the %s board', board => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      expect(pieceIdAt(2, 1)).toBeDefined()
      tap(board, 2, 1)
      expect(pill()).toHaveTextContent('Choose a Silver piece')
      expectUntouched(before)
      act(() => { jest.advanceTimersByTime(HINT_MS) })
      expect(pill()).toHaveTextContent('Your move · Silver')
    })

    test.each(BOARDS)('a bare tap of a shared square reaches no host callback, so the %s board shows no hint', board => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      const result = tap(board, 4, 1)
      if (board === 'unity') expect(result).toBe('ignored')
      expect(pill()).toHaveTextContent('Your move · Silver')
      expect(pill()).not.toHaveAttribute('data-table-hint')
      expectUntouched(before)
    })

    test('the host callback explains an ambiguous move if a board ever sends one', () => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      const shared = getLegalMoves(before, 'player_one').find(move => {
        const end = move.path[move.path.length - 1]
        return end.row === 4 && end.col === 1
      })!
      let accepted: unknown
      act(() => { accepted = mockBoard.props.onSelectMove(shared) })
      expect(accepted).toBe(false)
      expect(pill()).toHaveTextContent('Choose a piece first')
      expectUntouched(before)
    })

    test('a repeated refusal restarts the hint window instead of cutting it short', () => {
      renderSolo()
      tap('unity', 7, 0)
      act(() => { jest.advanceTimersByTime(HINT_MS - 100) })
      tap('unity', 7, 2)
      act(() => { jest.advanceTimersByTime(HINT_MS - 100) })
      expect(pill()).toHaveTextContent('That piece has no move')
      act(() => { jest.advanceTimersByTime(100) })
      expect(pill()).toHaveTextContent('Your move · Silver')
    })

    test('restart drops a showing hint', () => {
      renderSolo()
      tap('unity', 7, 0)
      expect(pill()).toHaveTextContent('That piece has no move')
      fireEvent.click(screen.getByRole('button', { name: /open solo game menu/i }))
      fireEvent.click(screen.getByRole('button', { name: /restart game/i }))
      expect(pill()).toHaveTextContent('Your move · Silver')
      expect(pill()).not.toHaveAttribute('data-table-hint')
      act(() => { jest.advanceTimersByTime(HINT_MS) })
      expect(pill()).toHaveTextContent('Your move · Silver')
    })

    test('conceding retires a showing hint', () => {
      renderSolo()
      tap('unity', 7, 0)
      fireEvent.click(screen.getByRole('button', { name: /open solo game menu/i }))
      fireEvent.click(screen.getByRole('button', { name: /concede game/i }))
      // Asking first leaves the position, and so its hint, alone.
      expect(pill()).toHaveTextContent('That piece has no move')
      fireEvent.click(screen.getByRole('button', { name: /concede now/i }))
      expect(pill()).toHaveTextContent('Game complete')
      expect(pill()).not.toHaveAttribute('data-table-hint')
    })

    test('unmounting cancels the pending hint timer', () => {
      const { unmount } = renderSolo()
      const idle = jest.getTimerCount()
      tap('unity', 7, 0)
      expect(jest.getTimerCount()).toBe(idle + 1)
      unmount()
      expect(jest.getTimerCount()).toBeLessThanOrEqual(idle)
    })
  })

  test('can deselect, switch pieces, and recover from choosing a piece barred by a mandatory jump', () => {
    const state = {
      ...checkers.createInitialBoard(),
      pieces: [
        { id: 'jump', owner: 'player_one' as const, row: 5, col: 0, king: false },
        { id: 'other-jump', owner: 'player_one' as const, row: 5, col: 4, king: false },
        { id: 'blocked', owner: 'player_one' as const, row: 7, col: 6, king: false },
        { id: 'victim', owner: 'player_two' as const, row: 4, col: 1, king: false },
        { id: 'other-victim', owner: 'player_two' as const, row: 4, col: 5, king: false },
      ],
    }
    const initial = jest.spyOn(checkers, 'createInitialBoard').mockReturnValue(state)
    try {
      renderSolo()
      const select = (id: string) => fireEvent.click(screen.getByRole('button', { name: `Select ${id}` }))
      const board = screen.getByTestId('solo-board')
      select('jump')
      select('other-jump')
      expect(board).toHaveAttribute('data-selected', 'other-jump')
      select('other-jump')
      expect(board).toHaveAttribute('data-selected', '')
      select('jump')
      select('blocked')
      expect(board).toHaveAttribute('data-selected', '')
      expect(board).toHaveAttribute('data-helpers', '2')
      select('other-jump')
      fireEvent.click(screen.getByRole('button', { name: /make first move/i }))
      expect(board).toHaveAttribute('data-move-number', '1')
    } finally { initial.mockRestore() }
  })

  test('waits for the human animation, then applies a legal computer reply', async () => {
    let resolveChoice: ((choice: ShadowCheckersAiChoice) => void) | undefined
    mockChooseMove.mockImplementation(state => new Promise(resolve => {
      const move = getLegalMoves(state, 'player_two')[0]
      resolveChoice = choice => resolve(choice)
      expect(move).toBeDefined()
    }))
    renderSolo()

    fireEvent.click(screen.getByRole('button', { name: /select first piece/i }))
    fireEvent.click(screen.getByRole('button', { name: /make first move/i }))
    expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '1')
    expect(mockChooseMove).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: /present board/i }))
    await waitFor(() => expect(mockChooseMove).toHaveBeenCalledTimes(1))
    const aiState = mockChooseMove.mock.calls[0][0]
    const move = getLegalMoves(aiState, 'player_two')[0]
    await act(async () => resolveChoice?.({ move, difficulty: 'casual', depth: 2, nodes: 20, score: 0 }))

    await waitFor(() => expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '2'))
    expect(screen.getByTestId('solo-board')).toHaveAttribute('data-turn', 'player_one')
    expect(screen.getByText(/your move/i)).toBeInTheDocument()
  })

  test('restart aborts outstanding computer work and restores the opening board', async () => {
    let signal: AbortSignal | undefined
    mockChooseMove.mockImplementation((_state, options) => {
      signal = options.signal
      return new Promise(() => {})
    })
    renderSolo()
    fireEvent.click(screen.getByRole('button', { name: /select first piece/i }))
    fireEvent.click(screen.getByRole('button', { name: /make first move/i }))
    fireEvent.click(screen.getByRole('button', { name: /present board/i }))
    await waitFor(() => expect(mockChooseMove).toHaveBeenCalledTimes(1))

    fireEvent.click(screen.getByRole('button', { name: /open solo game menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /restart game/i }))
    // The first tap only asks: the search keeps running on the same position.
    expect(signal?.aborted).toBe(false)
    expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '1')
    fireEvent.click(screen.getByRole('button', { name: /restart now/i }))
    expect(signal?.aborted).toBe(true)
    expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '0')
    expect(screen.getByTestId('solo-board')).toHaveAttribute('data-turn', 'player_one')
  })

  test('closes the solo menu with Escape and returns focus to its toggle', () => {
    renderSolo()
    const toggle = screen.getByRole('button', { name: /open solo game menu/i })
    fireEvent.click(toggle)
    const menu = screen.getByRole('region', { name: /solo game menu/i })
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('region', { name: /solo game menu/i })).not.toBeInTheDocument()
    expect(toggle).toHaveFocus()
  })

  describe('solo menu', () => {
    const toggle = () => screen.getByRole('button', { name: /open solo game menu/i })
    const menu = () => screen.queryByRole('region', { name: /solo game menu/i })
    const button = (name: RegExp) => screen.getByRole('button', { name })
    const queryButton = (name: RegExp) => screen.queryByRole('button', { name })

    // One Silver move, so there is a game in progress to protect.
    function startGame() {
      renderSolo()
      tap('unity', 4, 7)
      const state: CheckersBoardState = mockBoard.props.state
      expect(state.moveNumber).toBe(1)
      return state
    }

    test('keeps every control, grouped in reading order', () => {
      renderSolo({ musicEnabled: true, musicPlaying: true })
      fireEvent.click(toggle())
      expect(toggle()).toHaveAttribute('aria-expanded', 'true')
      const groups = Array.from(menu()!.querySelectorAll('[role="group"]'))
      expect(groups.map(group => document.getElementById(group.getAttribute('aria-labelledby')!)?.textContent)).toEqual(['Game', 'Table', 'Sound'])
      expect(Array.from(menu()!.querySelectorAll('button')).map(control => control.textContent)).toEqual([
        'Choose game mode', 'Restart game', 'Concede game',
        'Camera help', 'Toggle accessible board', 'Last Move: Shown', 'Move Hints: On',
        'Master Sound: On', expect.stringMatching(/^Piece Sounds: (On|Off)$/), 'Music: On · Playing',
      ])
      expect(button(/master sound/i)).toHaveAttribute('aria-pressed', 'true')
      expect(button(/music/i)).toHaveAttribute('aria-pressed', 'true')
    })

    test('toggles stay in the menu and keep their meaning', () => {
      const onToggleMusic = jest.fn()
      const onToggleMasterSound = jest.fn()
      renderSolo({ onToggleMusic, onToggleMasterSound, masterSoundEnabled: false })
      fireEvent.click(toggle())
      expect(button(/master sound: off/i)).toHaveAttribute('aria-pressed', 'false')
      fireEvent.click(button(/master sound/i))
      fireEvent.click(button(/music: off/i))
      expect(onToggleMasterSound).toHaveBeenCalledTimes(1)
      expect(onToggleMusic).toHaveBeenCalledTimes(1)
      fireEvent.click(button(/move hints: on/i))
      expect(button(/move hints: off/i)).toHaveAttribute('aria-pressed', 'false')
      expect(mockBoard.props.showHints).toBe(false)
      fireEvent.click(button(/last move: shown/i))
      expect(button(/last move: hidden/i)).toHaveAttribute('aria-pressed', 'false')
      expect(menu()).toBeInTheDocument()
    })

    test('restart asks first, and Keep playing returns to the untouched game', () => {
      const before = startGame()
      fireEvent.click(toggle())
      fireEvent.click(button(/restart game/i))

      expect(mockBoard.props.state).toBe(before)
      const keep = button(/keep playing/i)
      expect(keep).toHaveFocus()
      const described = keep.getAttribute('aria-describedby')!.split(' ').map(id => document.getElementById(id)?.textContent).join(' ')
      expect(described).toMatch(/restart this game\?.*progress is lost/i)
      // Only the question is offered while it is open.
      expect(queryButton(/restart game/i)).not.toBeInTheDocument()
      expect(queryButton(/choose game mode/i)).not.toBeInTheDocument()

      fireEvent.click(keep)
      expect(menu()).not.toBeInTheDocument()
      expect(toggle()).toHaveFocus()
      expect(toggle()).toHaveAttribute('aria-expanded', 'false')
      expect(mockBoard.props.state).toBe(before)
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '1')

      // A cancelled question is not remembered the next time the menu opens.
      fireEvent.click(toggle())
      expect(button(/restart game/i)).toBeInTheDocument()
      expect(queryButton(/restart now/i)).not.toBeInTheDocument()
    })

    test('the second tap restarts and hands focus back to the menu trigger', () => {
      startGame()
      fireEvent.click(toggle())
      fireEvent.click(button(/restart game/i))
      fireEvent.click(button(/restart now/i))
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '0')
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-turn', 'player_one')
      expect(menu()).not.toBeInTheDocument()
      expect(toggle()).toHaveFocus()
    })

    test('Escape steps back from the question to the menu, then closes it', () => {
      const before = startGame()
      fireEvent.click(toggle())
      fireEvent.click(button(/restart game/i))
      fireEvent.keyDown(button(/keep playing/i), { key: 'Escape' })
      expect(menu()).toBeInTheDocument()
      expect(queryButton(/restart now/i)).not.toBeInTheDocument()
      expect(button(/restart game/i)).toHaveFocus()
      expect(mockBoard.props.state).toBe(before)

      fireEvent.click(button(/concede game/i))
      fireEvent.keyDown(button(/keep playing/i), { key: 'Escape' })
      expect(button(/concede game/i)).toHaveFocus()
      expect(mockBoard.props.state).toBe(before)

      fireEvent.keyDown(menu()!, { key: 'Escape' })
      expect(menu()).not.toBeInTheDocument()
      expect(toggle()).toHaveFocus()
      expect(mockBoard.props.state).toBe(before)
    })

    test('concede asks first and only the second tap ends the game', () => {
      const before = startGame()
      fireEvent.click(toggle())
      fireEvent.click(button(/concede game/i))
      expect(button(/keep playing/i)).toHaveFocus()
      expect(mockBoard.props.state).toBe(before)
      expect(mockBoard.props.state.winner).toBeFalsy()
      expect(screen.getByRole('status')).toHaveTextContent('Computer move · Black')

      fireEvent.click(button(/concede now/i))
      expect(mockBoard.props.state.winner).toBe('player_two')
      expect(mockBoard.props.state.winReason).toBe('resignation')
      expect(screen.getByRole('status')).toHaveTextContent('Game complete')
      expect(menu()).not.toBeInTheDocument()
      expect(toggle()).toHaveFocus()
    })

    test('concede asks even before the first move', () => {
      renderSolo()
      const before: CheckersBoardState = mockBoard.props.state
      fireEvent.click(toggle())
      fireEvent.click(button(/concede game/i))
      expectUntouched(before)
      fireEvent.click(button(/keep playing/i))
      expectUntouched(before)
    })

    test('tapping outside or the trigger cancels a pending question', () => {
      const before = startGame()
      fireEvent.click(toggle())
      fireEvent.click(button(/concede game/i))
      fireEvent.click(button(/close solo game menu/i))
      expect(menu()).not.toBeInTheDocument()
      expect(toggle()).toHaveFocus()
      expect(mockBoard.props.state).toBe(before)

      fireEvent.click(toggle())
      fireEvent.click(button(/restart game/i))
      fireEvent.click(toggle())
      expect(menu()).not.toBeInTheDocument()
      expect(mockBoard.props.state).toBe(before)
      fireEvent.click(toggle())
      expect(queryButton(/restart now/i)).not.toBeInTheDocument()
    })

    test('a finished game restarts at once and no longer offers concede', () => {
      startGame()
      fireEvent.click(toggle())
      fireEvent.click(button(/concede game/i))
      fireEvent.click(button(/concede now/i))
      fireEvent.click(toggle())
      expect(queryButton(/concede game/i)).not.toBeInTheDocument()
      fireEvent.click(button(/restart game/i))
      expect(queryButton(/restart now/i)).not.toBeInTheDocument()
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '0')
      expect(mockBoard.props.state.winner).toBeFalsy()
    })
  })

  describe('portrait pause', () => {
    const gate = () => screen.getByRole('dialog', { name: /rotate phone to play/i })
    const queryGate = () => screen.queryByRole('dialog', { name: /rotate phone to play/i })
    const gateButton = (name: RegExp) => within(gate()).getByRole('button', { name })
    const gateButtons = () => within(gate()).getAllByRole('button').map(control => control.textContent)
    const covered = () => document.querySelector('main')!

    // One Silver move, shown, with the computer's reply still being searched.
    async function startGameWithSearch(overrides: Parameters<typeof renderSolo>[0] = {}) {
      const signals: AbortSignal[] = []
      mockChooseMove.mockImplementation((_state, options) => {
        if (options.signal) signals.push(options.signal)
        return new Promise(() => {})
      })
      const view = renderSolo({ onRequestLandscape: jest.fn(), ...overrides })
      tap('unity', 4, 7)
      fireEvent.click(screen.getByRole('button', { name: /present board/i }))
      await waitFor(() => expect(mockChooseMove).toHaveBeenCalledTimes(1))
      return { view, signals, state: mockBoard.props.state as CheckersBoardState }
    }

    test('offers real actions and takes the covered game out of reach', async () => {
      renderSolo({ onRequestLandscape: jest.fn() })
      expect(queryGate()).not.toBeInTheDocument()
      expect(covered()).not.toHaveAttribute('inert')

      rotate(true)
      expect(gateButtons()).toEqual(['Enter landscape', 'Choose game mode'])
      expect(gate()).toHaveAttribute('aria-modal', 'true')
      expect(gate()).toHaveAccessibleDescription(/paused with every piece in place/i)
      await waitFor(() => expect(gateButton(/enter landscape/i)).toHaveFocus())

      // Nothing behind the pause is offered to pointer, keyboard or assistive tech.
      expect(covered()).toHaveAttribute('inert')
      expect(covered()).toHaveAttribute('aria-hidden', 'true')
      expect(covered()).toContainElement(screen.getByTestId('solo-board'))
      expect(screen.queryByRole('button', { name: /open solo game menu/i })).not.toBeInTheDocument()
      expect(mockBoard.props.paused).toBe(true)
      expect(mockBoard.props.disabled).toBe(true)
    })

    test('Tab never reaches the covered solo menu', async () => {
      renderSolo({ onRequestLandscape: jest.fn() })
      rotate(true)
      const first = gateButton(/enter landscape/i)
      const last = gateButton(/choose game mode/i)
      await waitFor(() => expect(first).toHaveFocus())

      // The reproduced defect: focus outside the pause, then Tab.
      act(() => { first.blur() })
      expect(document.body).toHaveFocus()
      fireEvent.keyDown(document, { key: 'Tab' })
      expect(first).toHaveFocus()

      last.focus()
      fireEvent.keyDown(document, { key: 'Tab' })
      expect(first).toHaveFocus()
      fireEvent.keyDown(document, { key: 'Tab', shiftKey: true })
      expect(last).toHaveFocus()
    })

    test('rotating back resumes the same game and restarts the computer search', async () => {
      const { signals, state } = await startGameWithSearch()
      expect(signals[0].aborted).toBe(false)

      rotate(true)
      expect(signals[0].aborted).toBe(true)
      expect(mockBoard.props.state).toBe(state)

      rotate(false)
      expect(queryGate()).not.toBeInTheDocument()
      expect(covered()).not.toHaveAttribute('inert')
      expect(covered()).not.toHaveAttribute('aria-hidden')
      expect(mockBoard.props.state).toBe(state)
      expect(mockBoard.props.paused).toBe(false)
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '1')
      await waitFor(() => expect(mockChooseMove).toHaveBeenCalledTimes(2))
      expect(mockChooseMove.mock.calls[1][0]).toBe(state)
      expect(signals[1].aborted).toBe(false)
      expect(screen.getByRole('button', { name: /open solo game menu/i })).toBeInTheDocument()
    })

    test('keeps the selection, table settings and comfort choices across a pause', async () => {
      renderSolo({ onRequestLandscape: jest.fn() })
      const toggle = screen.getByRole('button', { name: /open solo game menu/i })
      fireEvent.click(toggle)
      fireEvent.click(screen.getByRole('button', { name: /move hints: on/i }))
      const pieceSounds = screen.getByRole('button', { name: /piece sounds/i }).textContent
      fireEvent.click(screen.getByRole('button', { name: /close solo game menu/i }))
      tap('unity', 5, 0)
      const before: CheckersBoardState = mockBoard.props.state

      rotate(true)
      await waitFor(() => expect(gateButton(/enter landscape/i)).toHaveFocus())
      rotate(false)

      expect(mockBoard.props.state).toBe(before)
      expect(screen.getByTestId('solo-board')).toHaveAttribute('data-selected', 'p1-5-0')
      expect(mockBoard.props.showHints).toBe(false)
      expect(mockBoard.props.disabled).toBe(false)
      expect(toggle).toHaveFocus()
      fireEvent.click(toggle)
      expect(screen.getByRole('button', { name: /piece sounds/i })).toHaveTextContent(pieceSounds!)
    })

    test('an open restart question survives the pause untouched, focus included', async () => {
      const { state } = await startGameWithSearch()
      fireEvent.click(screen.getByRole('button', { name: /open solo game menu/i }))
      fireEvent.click(screen.getByRole('button', { name: /restart game/i }))
      expect(screen.getByRole('button', { name: /keep playing/i })).toHaveFocus()

      rotate(true)
      expect(screen.queryByRole('button', { name: /restart now/i })).not.toBeInTheDocument()
      await waitFor(() => expect(gateButton(/enter landscape/i)).toHaveFocus())
      rotate(false)

      expect(screen.getByRole('button', { name: /restart now/i })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /keep playing/i })).toHaveFocus()
      expect(mockBoard.props.state).toBe(state)
    })

    test('a refused landscape request keeps the pause and rotation still resumes', async () => {
      const onRequestLandscape = jest.fn(() => Promise.reject(new Error('Fullscreen refused')))
      renderSolo({ onRequestLandscape })
      rotate(true)
      expect(within(gate()).getByRole('status')).toBeEmptyDOMElement()

      await act(async () => { fireEvent.click(gateButton(/enter landscape/i)) })
      expect(onRequestLandscape).toHaveBeenCalledTimes(1)
      expect(gateButtons()).toEqual(['Enter landscape', 'Choose game mode'])
      expect(within(gate()).getByRole('status')).toHaveTextContent(/turn your phone sideways/i)

      rotate(false)
      expect(queryGate()).not.toBeInTheDocument()
      expect(covered()).not.toHaveAttribute('inert')
      // The note belongs to that pause, not the next one.
      rotate(true)
      expect(within(gate()).getByRole('status')).toBeEmptyDOMElement()
    })

    test('an untouched board leaves for the mode chooser at once', () => {
      const onLeaveMode = jest.fn()
      renderSolo({ onLeaveMode, onRequestLandscape: jest.fn() })
      rotate(true)
      fireEvent.click(gateButton(/choose game mode/i))
      expect(onLeaveMode).toHaveBeenCalledTimes(1)
      expect(mockDispose).toHaveBeenCalled()
    })

    test('a game in progress asks first, and a repeated press lands on the safe choice', async () => {
      const onLeaveMode = jest.fn()
      const { state } = await startGameWithSearch({ onLeaveMode })
      rotate(true)
      fireEvent.click(gateButton(/choose game mode/i))

      expect(onLeaveMode).not.toHaveBeenCalled()
      // Stay takes the slot the pressed button held; leaving needs a different target.
      expect(gateButtons()).toEqual(['Leave game', 'Stay in game'])
      expect(gateButton(/stay in game/i)).toHaveFocus()
      expect(gate()).toHaveAccessibleDescription(/leave this game\?.*progress is lost/i)

      fireEvent.keyDown(document, { key: 'Escape' })
      expect(gateButtons()).toEqual(['Enter landscape', 'Choose game mode'])
      expect(gateButton(/choose game mode/i)).toHaveFocus()

      fireEvent.click(gateButton(/choose game mode/i))
      fireEvent.click(gateButton(/stay in game/i))
      expect(gateButton(/choose game mode/i)).toHaveFocus()
      expect(onLeaveMode).not.toHaveBeenCalled()
      expect(mockBoard.props.state).toBe(state)

      fireEvent.click(gateButton(/choose game mode/i))
      fireEvent.click(gateButton(/leave game/i))
      expect(onLeaveMode).toHaveBeenCalledTimes(1)
    })

    test('rotating back with the leave question open resumes and forgets the question', async () => {
      const onLeaveMode = jest.fn()
      const { state } = await startGameWithSearch({ onLeaveMode })
      rotate(true)
      fireEvent.click(gateButton(/choose game mode/i))
      rotate(false)
      expect(queryGate()).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /leave game/i })).not.toBeInTheDocument()
      expect(mockBoard.props.state).toBe(state)
      expect(onLeaveMode).not.toHaveBeenCalled()

      rotate(true)
      expect(gateButtons()).toEqual(['Enter landscape', 'Choose game mode'])
    })

    test('a directly embedded screen still pauses with a way out and resumes', async () => {
      const onLeaveMode = jest.fn()
      const { state } = await startGameWithSearch({ onLeaveMode, onRequestLandscape: undefined })
      rotate(true)
      expect(gateButtons()).toEqual(['Choose game mode'])
      await waitFor(() => expect(gateButton(/choose game mode/i)).toHaveFocus())
      fireEvent.click(gateButton(/choose game mode/i))
      expect(gateButtons()).toEqual(['Stay in game', 'Leave game'])
      expect(onLeaveMode).not.toHaveBeenCalled()

      rotate(false)
      expect(queryGate()).not.toBeInTheDocument()
      expect(mockBoard.props.state).toBe(state)
    })

    test('a showing result waits behind the pause and takes focus back afterwards', async () => {
      renderSolo({ onRequestLandscape: jest.fn() })
      fireEvent.click(screen.getByRole('button', { name: /open solo game menu/i }))
      fireEvent.click(screen.getByRole('button', { name: /concede game/i }))
      fireEvent.click(screen.getByRole('button', { name: /concede now/i }))
      fireEvent.click(screen.getByRole('button', { name: /present board/i }))
      await screen.findByRole('dialog', { name: /solo game result/i })
      await waitFor(() => expect(screen.getByRole('button', { name: /dismiss result/i })).toHaveFocus())

      rotate(true)
      expect(screen.queryByRole('dialog', { name: /solo game result/i })).not.toBeInTheDocument()
      await waitFor(() => expect(gateButton(/enter landscape/i)).toHaveFocus())
      gateButton(/choose game mode/i).focus()
      fireEvent.keyDown(document, { key: 'Tab' })
      expect(gateButton(/enter landscape/i)).toHaveFocus()

      rotate(false)
      expect(screen.getByRole('dialog', { name: /solo game result/i })).toBeInTheDocument()
      await waitFor(() => expect(screen.getByRole('button', { name: /dismiss result/i })).toHaveFocus())
      expect(mockBoard.props.state.winner).toBe('player_two')
    })

    test('the app flow reaches the pause with a working landscape request and exit', async () => {
      const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'requestFullscreen')
      // iOS-style refusal: the request is made and turned down.
      const requestFullscreen = jest.fn(() => Promise.reject(new Error('Fullscreen refused')))
      Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: requestFullscreen })
      const view = render(<ComfortProvider><ShadowCheckersExperience /></ComfortProvider>)
      try {
        await waitFor(() => expect(requestFullscreen).toHaveBeenCalledTimes(1))
        fireEvent.click(screen.getByRole('button', { name: /play computer/i }))
        fireEvent.click(screen.getByRole('button', { name: /enter the study/i }))
        expect(screen.getByTestId('solo-board')).toBeInTheDocument()
        expect(queryGate()).not.toBeInTheDocument()

        rotate(true)
        expect(gateButtons()).toEqual(['Enter landscape', 'Choose game mode'])
        await act(async () => { fireEvent.click(gateButton(/enter landscape/i)) })
        expect(requestFullscreen).toHaveBeenCalledTimes(2)
        // Refused, so still paused, and still resumable by turning the phone.
        expect(screen.getByTestId('solo-board')).toBeInTheDocument()
        rotate(false)
        expect(queryGate()).not.toBeInTheDocument()
        expect(screen.getByTestId('solo-board')).toHaveAttribute('data-move-number', '0')

        rotate(true)
        fireEvent.click(gateButton(/choose game mode/i))
        expect(screen.queryByTestId('solo-board')).not.toBeInTheDocument()
        // The chooser's own rotate screen takes over, with focus and a way out.
        expect(gateButtons()).toEqual(['Enter landscape', 'Back to entertainment'])
        expect(gateButton(/enter landscape/i)).toHaveFocus()
        rotate(false)
        expect(queryGate()).not.toBeInTheDocument()
        expect(screen.getByRole('button', { name: /play computer/i })).toBeInTheDocument()
      } finally {
        view.unmount()
        if (original) Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', original)
        else Reflect.deleteProperty(HTMLElement.prototype, 'requestFullscreen')
      }
    })
  })

  test('traps result focus and dismisses the modal with Escape', async () => {
    renderSolo()
    fireEvent.click(screen.getByRole('button', { name: /open solo game menu/i }))
    fireEvent.click(screen.getByRole('button', { name: /concede game/i }))
    fireEvent.click(screen.getByRole('button', { name: /concede now/i }))
    fireEvent.click(screen.getByRole('button', { name: /present board/i }))
    const dialog = await screen.findByRole('dialog', { name: /solo game result/i })
    const dismiss = screen.getByRole('button', { name: /dismiss result/i })
    await waitFor(() => expect(dismiss).toHaveFocus())
    const last = screen.getByRole('button', { name: /choose mode/i })
    last.focus()
    fireEvent.keyDown(document, { key: 'Tab' })
    expect(dismiss).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(dialog).not.toBeInTheDocument()
  })
})
