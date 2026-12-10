import { Platform, Share } from 'react-native'
import { requireOptionalNativeModule } from 'expo-modules-core'
import { captureFortuneCard, shareFortuneImage } from '../lib/fortuneShare'
const mockWrite = jest.fn(async (..._args: unknown[]) => {}), mockDelete = jest.fn(async (..._args: unknown[]) => {})
jest.mock('expo-modules-core', () => ({ requireOptionalNativeModule: jest.fn() }))
jest.mock('expo-file-system/legacy', () => ({ cacheDirectory: 'file:///cache/', EncodingType: { Base64: 'base64' }, writeAsStringAsync: (...args: unknown[]) => mockWrite(...args), deleteAsync: (...args: unknown[]) => mockDelete(...args) }))
const original = Platform.OS
afterEach(() => { Object.defineProperty(Platform, 'OS', { value: original }); jest.restoreAllMocks(); jest.clearAllMocks() })
it('exports a PNG at the full card aspect ratio', async () => {
  const toDataURL = jest.fn((callback: (data: string) => void, _options?: object) => callback('png'))
  expect(await captureFortuneCard({ props: { width: 360, height: 560 }, toDataURL } as any)).toBe('png')
  expect(toDataURL.mock.calls[0][1]).toEqual({ width: 1080, height: 1680 })
})
it('shares a local PNG on Android with the actual native signature and cleans up', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android' })
  const shareAsync = jest.fn(async () => {})
  // ExpoSharing on Android intentionally has no isAvailableAsync method.
  ;(requireOptionalNativeModule as jest.Mock).mockReturnValue({ shareAsync })
  await shareFortuneImage('pngdata', '2026-12-10')
  expect(mockWrite).toHaveBeenCalledWith('file:///cache/love-fortune-2026-12-10.png', 'pngdata', { encoding: 'base64' })
  expect(shareAsync).toHaveBeenCalledWith('file:///cache/love-fortune-2026-12-10.png', expect.objectContaining({ mimeType: 'image/png' }))
  expect(mockDelete).toHaveBeenCalledTimes(1)
})
it('keeps an older Android binary safe and does not falsely report text sharing as image sharing', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android' }); (requireOptionalNativeModule as jest.Mock).mockReturnValue(null)
  await expect(shareFortuneImage('pngdata', '2026-12-10')).rejects.toThrow('새 앱 설치')
  expect(mockWrite).not.toHaveBeenCalled()
})
it('uses the existing iOS file share sheet without requiring a new native module', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'ios' }); (requireOptionalNativeModule as jest.Mock).mockReturnValue(null)
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' })
  await shareFortuneImage('pngdata', '2026-12-10')
  expect(share).toHaveBeenCalledWith({ url: 'file:///cache/love-fortune-2026-12-10.png' }, { subject: '오늘의 연애운' })
  expect(mockDelete).toHaveBeenCalledTimes(1)
})
