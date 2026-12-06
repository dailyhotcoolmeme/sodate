import { AppState } from 'react-native'
import { hasNativeAds } from './nativeAds'

let initialization: Promise<void> | null = null
function waitUntilActive(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => { subscription.remove(); clearTimeout(timer); resolve() }
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') done() })
    const timer = setTimeout(done, 5000)
  })
}

export function initializeDatingAds(): Promise<void> {
  if (!hasNativeAds()) return Promise.resolve()
  if (initialization) return initialization
  initialization = (async () => {
    // Restore advertising only; notifications remain removed as directed by the owner.
    await waitUntilActive()
    try {
      const tracking = await import('expo-tracking-transparency')
      const permission = await tracking.getTrackingPermissionsAsync()
      if (permission.status === 'undetermined') {
        await new Promise((resolve) => setTimeout(resolve, 700))
        await tracking.requestTrackingPermissionsAsync()
      }
    } catch {
      // Tracking permission is optional. Advertising also works when it is denied.
    }
    await new Promise((resolve) => setTimeout(resolve, 4000))
    const mobileAds = require('react-native-google-mobile-ads').default
    await mobileAds().initialize()
  })().catch((error) => { initialization = null; throw error })
  return initialization
}
