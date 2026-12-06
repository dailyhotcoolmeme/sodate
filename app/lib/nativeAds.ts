import { Platform, TurboModuleRegistry } from 'react-native'

export function hasNativeAds(): boolean {
  return Platform.OS !== 'web' && TurboModuleRegistry.get('RNGoogleMobileAdsModule') !== null
}
