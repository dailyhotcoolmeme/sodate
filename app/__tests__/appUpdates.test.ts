import { renderHook, waitFor } from '@testing-library/react-native'
import * as Updates from 'expo-updates'
import { useAppUpdates } from '@/hooks/useAppUpdates'

let mockPending = false
jest.mock('expo-updates', () => ({
  isEnabled: true,
  useUpdates: () => ({ isUpdatePending: mockPending }),
  checkForUpdateAsync: jest.fn(), fetchUpdateAsync: jest.fn(), reloadAsync: jest.fn(),
}))
beforeEach(() => {
  jest.clearAllMocks()
  mockPending = false
  jest.mocked(Updates.checkForUpdateAsync).mockResolvedValue({ isAvailable: false } as any)
  jest.mocked(Updates.fetchUpdateAsync).mockResolvedValue({ isNew: true } as any)
  jest.mocked(Updates.reloadAsync).mockResolvedValue(undefined as any)
})
it('downloads an available update without reloading before it is pending', async () => {
  jest.mocked(Updates.checkForUpdateAsync).mockResolvedValue({ isAvailable: true } as any)
  renderHook(() => useAppUpdates(true, true))
  await waitFor(() => expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1))
  expect(Updates.reloadAsync).not.toHaveBeenCalled()
})
it('keeps drafts and detail views intact, then applies the pending update once safe', async () => {
  mockPending = true
  const screen = renderHook<void, { safe: boolean }>(({ safe }) => useAppUpdates(true, safe), { initialProps: { safe: false } })
  expect(Updates.reloadAsync).not.toHaveBeenCalled()
  screen.rerender({ safe: true })
  await waitFor(() => expect(Updates.reloadAsync).toHaveBeenCalledTimes(1))
  screen.rerender({ safe: true })
  expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
})
it('does not check or reload before app startup is ready', () => {
  mockPending = true
  renderHook(() => useAppUpdates(false, true))
  expect(Updates.checkForUpdateAsync).not.toHaveBeenCalled()
  expect(Updates.reloadAsync).not.toHaveBeenCalled()
})
