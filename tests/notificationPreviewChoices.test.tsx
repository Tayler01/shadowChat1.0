import { fireEvent, render, screen } from '@testing-library/react'
import { NotificationPreviewChoices } from '../src/components/settings/NotificationPreviewChoices'

test('the saved preview choice controls the sample and exposes the private off option', () => {
  const onModeChange = jest.fn()
  const view = render(<NotificationPreviewChoices mode="full" mediaEnabled onModeChange={onModeChange} />)
  expect(screen.getByRole('radio', { name: 'Sender and message' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.getByText('Love the colours in this one!')).toBeVisible()
  fireEvent.click(screen.getByRole('radio', { name: 'Private (previews off)' }))
  expect(onModeChange).toHaveBeenCalledWith('private')
  view.rerender(<NotificationPreviewChoices mode="private" mediaEnabled onModeChange={onModeChange} />)
  expect(screen.getByRole('radio', { name: 'Private (previews off)' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByText('Love the colours in this one!')).toBeNull()
  expect(screen.queryByText('JJ')).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'Sender only' }))
  expect(onModeChange).toHaveBeenCalledWith('sender_only')
  view.rerender(<NotificationPreviewChoices mode="sender_only" mediaEnabled onModeChange={onModeChange} />)
  expect(screen.getByRole('radio', { name: 'Sender only' })).toHaveAttribute('aria-checked', 'true')
  expect(screen.queryByText('Love the colours in this one!')).toBeNull()
})
