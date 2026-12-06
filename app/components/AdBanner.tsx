import { hasNativeAds } from '@/lib/nativeAds'
import type { ComponentProps } from 'react'
import type NativeComponent from './ads/NativeAdBanner'

// Older lightweight installations lack the native SDK. Never import its JS entry there.
export default function AdBanner(props: ComponentProps<typeof NativeComponent>) {
  if (!hasNativeAds()) return null
  const NativeAd = require('./ads/NativeAdBanner').default as typeof NativeComponent
  return <NativeAd {...props} />
}
