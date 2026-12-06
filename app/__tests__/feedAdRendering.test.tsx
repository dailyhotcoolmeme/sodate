import React from 'react'
import { render, fireEvent } from '@testing-library/react-native'
import AdListItem from '@/components/ads/NativeAdListItem'
import { claimPooledNativeAd } from '@/lib/ads'
import { track } from '@/lib/analytics'

jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))
jest.mock('@/lib/initAds', () => ({ initializeDatingAds: () => Promise.resolve() }))
jest.mock('@/lib/ads', () => ({ getFeedNativeAdUnitId: () => 'feed-unit', claimPooledNativeAd: jest.fn() }))
jest.mock('react-native-google-mobile-ads', () => {
  const { View } = require('react-native')
  return {
    NativeAd: { createForAdRequest: jest.fn() },
    NativeAdView: ({ nativeAd, ...props }: any) => <View {...props} testID="native-ad-view" />,
    NativeAsset: ({ children }: any) => children,
    NativeAssetType: { HEADLINE: 'headline', BODY: 'body', CALL_TO_ACTION: 'callToAction' },
    NativeMediaView: View,
    NativeAdEventType: { IMPRESSION: 'impression' },
  }
})

beforeEach(() => jest.clearAllMocks())
function readyAd() {
  const remove = jest.fn()
  const ad = { headline: '광고 제목', advertiser: '광고주', destroy: jest.fn(), addAdEventListener: jest.fn(() => ({ remove })) }
  jest.mocked(claimPooledNativeAd).mockReturnValue(ad as any)
  return { ad, remove }
}
it('keeps a loaded feed native view measurable and reports its actual layout', () => {
  readyAd()
  const screen = render(<AdListItem />)
  const view = screen.getByTestId('native-ad-view')
  expect(view.props.style.minHeight).toBeGreaterThanOrEqual(144)
  fireEvent(view, 'layout', { nativeEvent: { layout: { width: 360, height: 144 } } })
  expect(track).toHaveBeenCalledWith('ad_layout', { properties: { slot: 'feed', variant: 'thumb', width: 360, height: 144 } })
})
it('reports a displayed impression only after the SDK impression event and removes the listener', () => {
  const { ad, remove } = readyAd()
  const screen = render(<AdListItem variant="wide" />)
  expect(track).not.toHaveBeenCalledWith('ad_impression', expect.anything())
  expect(screen.getByTestId('native-ad-view').props.style.minHeight).toBeGreaterThan(168)
  expect(ad.addAdEventListener).toHaveBeenCalledWith('impression', expect.any(Function))
  ;(ad.addAdEventListener.mock.calls[0] as any)[1]()
  expect(track).toHaveBeenCalledWith('ad_impression', { properties: { slot: 'feed', variant: 'wide', unit: 'feed-unit' } })
  screen.unmount()
  expect(remove).toHaveBeenCalledTimes(1)
})
