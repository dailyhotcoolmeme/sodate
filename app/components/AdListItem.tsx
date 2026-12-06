import { hasNativeAds } from '@/lib/nativeAds'
import type { ComponentProps } from 'react'
import type NativeComponent from './ads/NativeAdListItem'

// Older lightweight installations lack the native SDK. Never import its JS entry there.
export default function AdListItem(props: ComponentProps<typeof NativeComponent>) {
  if (!hasNativeAds()) return null
  const NativeAd = require('./ads/NativeAdListItem').default as typeof NativeComponent
  return <NativeAd {...props} />
}
