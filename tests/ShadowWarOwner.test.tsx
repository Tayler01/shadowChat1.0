import { fireEvent, render, screen } from '@testing-library/react'
import { ShadowWarScreen } from '../src/features/games/shadow-war/ShadowWarScreen'
import { createWarSound } from '../src/features/games/shadow-war/sound'
import { startCampaign } from '../src/features/games/shadow-war/engine/campaign'

let mockOwner = 'a'
jest.mock('../src/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: mockOwner } }) }))
jest.mock('../src/hooks/useComfortPreferences', () => ({
  useComfortPreferences: () => ({ effectivePreferences: { motion: 'none', gameMusic: false, gameSfx: false }, updatePreferences: jest.fn() }),
}))
jest.mock('../src/features/games/shadow-war/components/WarBoard', () => ({
  WarBoard: ({ submit, hand }: { submit: (move: unknown) => void; hand: unknown[] }) => <button
    onClick={() => submit(jest.requireActual('../src/features/games/shadow-war/engine/campaign').suggestOrder(hand))}
  >Submit order</button>,
}))
jest.mock('../src/features/games/shadow-war/components/WarOnline', () => ({
  WarOnline: ({ initialSessionId }: { initialSessionId: string }) => <div>Duel {initialSessionId}</div>,
}))

test('changing owners during a solo turn reloads the new campaign and keeps both records isolated', () => {
  const key = (id: string) => 'shadow-chat:war:' + id + ':bannockburn-v2'
  for (const id of ['a', 'b']) sessionStorage.setItem(key(id), JSON.stringify(startCampaign(id, 'Squire', 3, 'scotland')))
  const before = sessionStorage.getItem(key('a'))
  const props = { audio: createWarSound(), onExit: jest.fn() }
  const suspended = jest.spyOn(props.audio, 'suspend')
  const view = render(<ShadowWarScreen {...props} />)
  fireEvent.click(screen.getByText(/Continue/))
  expect(screen.getByText('Submit order')).toBeVisible()
  mockOwner = 'b'
  view.rerender(<ShadowWarScreen {...props} />)
  expect(suspended).toHaveBeenCalled()
  expect(screen.queryByText('Submit order')).toBeNull()
  fireEvent.click(screen.getByText(/Continue/))
  fireEvent.click(screen.getByText('Submit order'))
  expect(JSON.parse(sessionStorage.getItem(key('b'))!).id).toBe('b')
  expect(sessionStorage.getItem(key('a'))).toBe(before)
  view.rerender(<ShadowWarScreen {...props} initialSessionId="target" />)
  expect(screen.getByText('Duel target')).toBeVisible()
  view.rerender(<ShadowWarScreen {...props} initialSessionId="other" />)
  expect(screen.getByText('Duel other')).toBeVisible()
})
