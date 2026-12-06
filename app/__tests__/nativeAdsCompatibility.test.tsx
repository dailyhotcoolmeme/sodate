import React from 'react'
import { render } from '@testing-library/react-native'
import AdBanner from '@/components/AdBanner'
import AdListItem from '@/components/AdListItem'

jest.mock('@/lib/nativeAds', () => ({ hasNativeAds: () => false }))
jest.mock('@/components/ads/NativeAdBanner', () => { throw new Error('Native SDK must not be imported on the old lightweight installation') })
jest.mock('@/components/ads/NativeAdListItem', () => { throw new Error('Native SDK must not be imported on the old lightweight installation') })

it('keeps detail pages working on installations without the native advertising SDK', () => {
  expect(render(<AdBanner />).toJSON()).toBeNull()
})
it('keeps the feed working on installations without the native advertising SDK', () => {
  expect(render(<AdListItem />).toJSON()).toBeNull()
})
