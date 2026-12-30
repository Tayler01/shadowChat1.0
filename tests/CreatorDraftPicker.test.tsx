import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import CreatorDraftPicker from '../src/features/shadow-pin/creator/CreatorDraftPicker'
import { fetchShadowPinImage } from '../src/features/shadow-pin/api/shadowPinApi'
import { getCreatorDraftForResume } from '../src/features/shadow-pin/creator/creatorApi'
import { listCreatorAttention } from '../src/features/shadow-pin/creator/creatorAttention'

jest.mock('../src/features/shadow-pin/api/shadowPinApi', () => ({ fetchShadowPinImage: jest.fn() }))
jest.mock('../src/features/shadow-pin/creator/creatorApi', () => ({ getCreatorDraftForResume: jest.fn() }))
jest.mock('../src/features/shadow-pin/creator/creatorAttention', () => ({ listCreatorAttention: jest.fn() }))
jest.mock('../src/features/shadow-pin/creator/creatorHistory', () => ({
  enterCreatorStudioHistory: jest.fn(), requestCreatorStudioClose: jest.fn(),
}))
jest.mock('../src/components/ui/PrivateMediaImage', () => ({ PrivateMediaImage: () => null }))

const item = { draftId: 'edit', targetImageId: 'pin', title: 'Revised title', state: 'processing' }
const target = { id: 'pin', creator_id: 'owner' }
const bundle = { draft: { id: 'edit', targetImageId: 'pin' }, asset: { state: 'processing' } }

beforeEach(() => {
  jest.clearAllMocks()
  ;(listCreatorAttention as jest.Mock).mockResolvedValue([item])
  ;(fetchShadowPinImage as jest.Mock).mockResolvedValue(target)
  ;(getCreatorDraftForResume as jest.Mock).mockResolvedValue(bundle)
})

test('even a single unfinished edit leads to that exact target and processing draft', async () => {
  const resume = jest.fn()
  render(<CreatorDraftPicker owner="owner" canEdit={() => true} onClose={jest.fn()} onResume={resume} />)
  fireEvent.click(await screen.findByRole('button', { name: /Revised title.*Edit Pin.*Processing/i }))
  await waitFor(() => expect(resume).toHaveBeenCalledWith(target, expect.objectContaining({ bundle })))
  expect(getCreatorDraftForResume).toHaveBeenCalledWith('owner', 'edit')
  expect(fetchShadowPinImage).toHaveBeenCalledWith('pin')
})

test.each(['removed', 'revoked', 'terminal'])('a %s edit is recoverable instead of opening a blank creation', async failure => {
  const resume = jest.fn()
  ;(listCreatorAttention as jest.Mock).mockResolvedValue([item, { draftId: 'create', title: 'Beach', targetImageId: null }])
  if (failure === 'removed') (fetchShadowPinImage as jest.Mock).mockResolvedValue(null)
  if (failure === 'terminal') (getCreatorDraftForResume as jest.Mock).mockResolvedValue(null)
  render(<CreatorDraftPicker owner="owner" canEdit={() => failure !== 'revoked'} onClose={jest.fn()} onResume={resume} />)
  expect(await screen.findByRole('button', { name: /Beach.*New Pin/ })).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Revised title/ }))
  expect(await screen.findByText(/no longer available to edit/)).toBeInTheDocument()
  expect(resume).not.toHaveBeenCalled()
})
