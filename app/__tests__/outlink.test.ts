import { Linking } from 'react-native'
import { openOutlink } from '@/lib/outlink'
import { isAllowedOutlink } from '@/lib/security'
import { PARTNER_PAGE_URL } from '@/lib/serviceLinks'
import { useAppAlertStore } from '@/lib/appAlert'
beforeEach(() => {
  jest.clearAllMocks()
  useAppAlertStore.setState({ current: null, queue: [], dismissId: 0, rootBlockers: 0 })
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
})
afterEach(() => jest.restoreAllMocks())
it('opens the actual partnership URL through the real URL validator and native linking boundary', async () => {
  expect(isAllowedOutlink(PARTNER_PAGE_URL)).toBe(true)
  await openOutlink(PARTNER_PAGE_URL)
  expect(Linking.openURL).toHaveBeenCalledWith('https://moitbiz.com/partner')
  expect(useAppAlertStore.getState().current).toBeNull()
})
it.each(['https://moitbiz.com.evil.example/partner', 'https://moitbiz.com@evil.example/partner', 'javascript://moitbiz.com/partner', 'file:///moitbiz.com/partner'])('keeps an unrelated or unsafe URL blocked: %s', async url => {
  expect(isAllowedOutlink(url)).toBe(false)
  await openOutlink(url)
  expect(Linking.openURL).not.toHaveBeenCalled()
})
it('does not queue the same failure repeatedly while its notice is already visible', async () => {
  await openOutlink('https://blocked.example')
  await openOutlink('https://blocked.example')
  await openOutlink('https://blocked.example')
  expect(useAppAlertStore.getState().current?.title).toBe('링크를 열 수 없습니다')
  expect(useAppAlertStore.getState().queue).toHaveLength(0)
})
it('does not open the same URL twice while opening is pending, and allows a later retry', async () => {
  let finish!: () => void
  jest.mocked(Linking.openURL).mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
  const first = openOutlink(PARTNER_PAGE_URL)
  await openOutlink(PARTNER_PAGE_URL)
  expect(Linking.openURL).toHaveBeenCalledTimes(1)
  finish(); await first
  await openOutlink(PARTNER_PAGE_URL)
  expect(Linking.openURL).toHaveBeenCalledTimes(2)
})
