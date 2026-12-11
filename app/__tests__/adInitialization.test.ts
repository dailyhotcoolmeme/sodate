import { initializeDatingAds, runPostOnboardingSetup } from '@/lib/initAds'
import mobileAds from 'react-native-google-mobile-ads'
import { registerForPushNotifications } from '@/hooks/usePushNotification'
const mockInitialize = jest.fn().mockResolvedValue({})
jest.mock('react-native-google-mobile-ads', () => ({ __esModule: true, default: () => ({ initialize: (...args: any[]) => mockInitialize(...args) }) }))
jest.mock('@/hooks/usePushNotification', () => ({ registerForPushNotifications: jest.fn().mockResolvedValue(undefined) }))
jest.mock('expo-tracking-transparency', () => ({ getTrackingPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted', canAskAgain: false }) }))
it('waits for post-onboarding SDK initialization before releasing feed and detail requests', async () => {
  jest.useFakeTimers()
  try {
    let ready = false
    const waiting = initializeDatingAds().then(() => { ready = true })
    await Promise.resolve()
    expect(ready).toBe(false)
    expect(registerForPushNotifications).not.toHaveBeenCalled()
    await runPostOnboardingSetup()
    expect(registerForPushNotifications).toHaveBeenCalledTimes(1)
    expect(mobileAds().initialize).toBeTruthy()
    expect(mockInitialize).not.toHaveBeenCalled()
    await jest.runAllTimersAsync(); await waiting
    expect(mockInitialize).toHaveBeenCalledTimes(1)
    expect(ready).toBe(true)
    await runPostOnboardingSetup()
    expect(mockInitialize).toHaveBeenCalledTimes(1)
  } finally { jest.useRealTimers() }
})
