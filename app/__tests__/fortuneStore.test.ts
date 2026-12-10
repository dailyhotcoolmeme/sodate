import AsyncStorage from '@react-native-async-storage/async-storage'
import { FORTUNE_PROFILE_KEY, useFortuneStore } from '../stores/fortuneStore'
import type { FortuneProfile } from '../lib/loveFortune'
const profile: FortuneProfile = { birthday: '1996-05-21', gender: 'female', calendar: 'solar', leapMonth: false, birthTime: null, region: null }
beforeEach(async () => { await AsyncStorage.clear(); useFortuneStore.setState({ profile: null, loaded: false, error: '' }) })
afterEach(() => jest.restoreAllMocks())
it('saves explicitly and restores on next launch without resubmission', async () => {
  await useFortuneStore.getState().save(profile)
  useFortuneStore.setState({ profile: null, loaded: false })
  await useFortuneStore.getState().hydrate()
  expect(useFortuneStore.getState().profile).toEqual(profile)
  expect(await AsyncStorage.getAllKeys()).toEqual([FORTUNE_PROFILE_KEY])
})
it('does not report success or change the stored profile when storage fails', async () => {
  await useFortuneStore.getState().save(profile)
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('storage full'))
  await expect(useFortuneStore.getState().save({ ...profile, birthday: '1997-05-21' })).rejects.toThrow()
  expect(useFortuneStore.getState().profile).toEqual(profile)
})
it('deletes only the private fortune profile and preserves unrelated identity', async () => {
  await useFortuneStore.getState().save(profile); await AsyncStorage.setItem('sodate_review_token', 'keep')
  await useFortuneStore.getState().clear()
  expect(useFortuneStore.getState().profile).toBeNull()
  expect(await AsyncStorage.getItem(FORTUNE_PROFILE_KEY)).toBeNull()
  expect(await AsyncStorage.getItem('sodate_review_token')).toBe('keep')
})
it('shows an error rather than pretending that a failed load was an empty profile', async () => {
  jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('read failed'))
  await useFortuneStore.getState().hydrate()
  expect(useFortuneStore.getState().loaded).toBe(false)
  expect(useFortuneStore.getState().error).toBeTruthy()
  await useFortuneStore.getState().hydrate()
  expect(useFortuneStore.getState().loaded).toBe(true)
})
