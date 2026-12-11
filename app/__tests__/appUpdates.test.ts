jest.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: jest.fn(() => ({ remove: jest.fn() })) } }))
jest.mock('expo-updates', () => ({ isEnabled: true, checkForUpdateAsync: jest.fn(), fetchUpdateAsync: jest.fn(), reloadAsync: jest.fn() }))
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve() }
let updates: typeof import('expo-updates')
let app: typeof import('@/lib/appUpdates')
let foreground: () => void
let stop: (() => void) | undefined
beforeEach(() => {
  jest.resetModules(); jest.useFakeTimers(); (globalThis as any).__DEV__ = false
  updates = require('expo-updates'); app = require('@/lib/appUpdates')
  jest.mocked(updates.checkForUpdateAsync).mockResolvedValue({ isAvailable: true } as any)
  jest.mocked(updates.fetchUpdateAsync).mockResolvedValue({} as any)
  jest.mocked(updates.reloadAsync).mockResolvedValue(undefined as never)
  foreground = () => require('react-native').AppState.addEventListener.mock.calls[0][1]('active')
})
afterEach(() => { stop?.(); stop = undefined; jest.useRealTimers(); (globalThis as any).__DEV__ = true })
it('waits until both the initial home and all open editors are released', async () => {
  app.setUpdateHold(true, 'home'); app.setUpdateHold(true, 'reply')
  stop = app.initAppUpdateChecker(); await flush()
  expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
  app.setUpdateHold(false, 'home'); await flush()
  expect(updates.reloadAsync).not.toHaveBeenCalled()
  app.setUpdateHold(false, 'reply'); await flush()
  expect(updates.reloadAsync).toHaveBeenCalledTimes(1)
})
it('does not reload in the gap when a confirmation opens another popup', async () => {
  app.setUpdateHold(true, 'confirmation'); stop = app.initAppUpdateChecker(); await flush()
  app.setUpdateHold(false, 'confirmation'); app.setUpdateHold(true, 'profile'); await flush()
  expect(updates.reloadAsync).not.toHaveBeenCalled()
  app.setUpdateHold(false, 'profile'); await flush()
  expect(updates.reloadAsync).toHaveBeenCalledTimes(1)
})
it('does not start overlapping update requests on repeated foreground events', async () => {
  let finish!: (value: any) => void
  jest.mocked(updates.checkForUpdateAsync).mockImplementation(() => new Promise(resolve => { finish = resolve }))
  stop = app.initAppUpdateChecker(); foreground(); foreground()
  expect(updates.checkForUpdateAsync).toHaveBeenCalledTimes(1)
  finish({ isAvailable: true }); await flush()
  expect(updates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
  expect(updates.reloadAsync).toHaveBeenCalledTimes(1)
})
it('keeps a failed reload pending for a later safe opportunity', async () => {
  jest.mocked(updates.reloadAsync).mockRejectedValueOnce(new Error('reload unavailable'))
  stop = app.initAppUpdateChecker(); await flush()
  app.setUpdateHold(true, 'editor'); app.setUpdateHold(false, 'editor'); await flush()
  expect(updates.reloadAsync).toHaveBeenCalledTimes(2)
})
