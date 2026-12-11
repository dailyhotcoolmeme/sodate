import AsyncStorage from '@react-native-async-storage/async-storage'
import { FORTUNE_PROFILE_KEY, useFortuneStore } from '../stores/fortuneStore'
import type { FortuneProfile } from '../lib/loveFortune'
import { recordFortuneRead } from '../lib/fortuneHistory'
jest.mock('../lib/fortuneHistory', () => ({ recordFortuneRead: jest.fn().mockResolvedValue(undefined), FORTUNE_PROFILE_CONSENT_VERSION: 'fortune-profile-2026-12-11-v1' }))
const profile: FortuneProfile = { birthday: '1996-05-21', gender: 'female', calendar: 'solar', leapMonth: false, birthTime: null, region: null }
beforeEach(async () => { await AsyncStorage.clear(); jest.clearAllMocks(); useFortuneStore.setState({ profile: null, viewedDay: null, loaded: false, error: '', profileRecording: false, profileConsentAt: null }) })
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

it('records a successful lookup and restores it independently from community posting',async()=>{
 await useFortuneStore.getState().view(profile);const day=useFortuneStore.getState().viewedDay;expect(day).toMatch(/^\d{4}-\d{2}-\d{2}$/);useFortuneStore.setState({profile:null,viewedDay:null,loaded:false});await useFortuneStore.getState().hydrate();expect(useFortuneStore.getState().viewedDay).toBe(day);expect(useFortuneStore.getState().profile).toEqual(profile)
})
it('does not create a lookup record when saving the lookup fails',async()=>{
 await useFortuneStore.getState().save(profile);jest.spyOn(AsyncStorage,'setItem').mockRejectedValueOnce(new Error('storage full'));await expect(useFortuneStore.getState().view(profile)).rejects.toThrow();expect(useFortuneStore.getState().viewedDay).toBeNull()
})
it('migrates old flat birth information without inventing a lookup',async()=>{
 await AsyncStorage.setItem(FORTUNE_PROFILE_KEY,JSON.stringify(profile));await useFortuneStore.getState().hydrate();expect(useFortuneStore.getState().profile).toEqual(profile);expect(useFortuneStore.getState().viewedDay).toBeNull()
})
it('records only successful explicit calculations, not save, hydrate, or failed reads', async () => {
  await useFortuneStore.getState().save(profile)
  await useFortuneStore.getState().hydrate()
  expect(recordFortuneRead).not.toHaveBeenCalled()
  const card = await useFortuneStore.getState().view(profile)
  expect(recordFortuneRead).toHaveBeenCalledTimes(1)
  expect(recordFortuneRead).toHaveBeenCalledWith(card)
  jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('full'))
  await expect(useFortuneStore.getState().view(profile)).rejects.toThrow()
  expect(recordFortuneRead).toHaveBeenCalledTimes(1)
})
it('still completes a valid lookup when logging is unavailable', async () => {
  jest.mocked(recordFortuneRead).mockRejectedValueOnce(new Error('offline'))
  const card = await useFortuneStore.getState().view(profile)
  expect(useFortuneStore.getState().viewedDay).toBe(card.date)
})
it('does not treat a legacy profile as consent and restores a new explicit decision', async () => {
  await AsyncStorage.setItem(FORTUNE_PROFILE_KEY, JSON.stringify({ version: 2, profile, viewedDay: '2026-12-10', profileRecording: true }))
  await useFortuneStore.getState().hydrate()
  expect(useFortuneStore.getState().profileRecording).toBe(false)
  await useFortuneStore.getState().view(profile, true)
  expect(recordFortuneRead).toHaveBeenLastCalledWith(expect.anything(), profile, expect.objectContaining({ version: 'fortune-profile-2026-12-11-v1' }))
  const accepted = useFortuneStore.getState().profileConsentAt
  useFortuneStore.setState({ loaded: false, profileRecording: false, profileConsentAt: null })
  await useFortuneStore.getState().hydrate()
  expect(useFortuneStore.getState().profileRecording).toBe(true)
  expect(useFortuneStore.getState().profileConsentAt).toBe(accepted)
  await useFortuneStore.getState().view(profile, false)
  expect(recordFortuneRead).toHaveBeenLastCalledWith(expect.anything())
  expect(useFortuneStore.getState().profileRecording).toBe(false)
  expect(JSON.parse((await AsyncStorage.getItem(FORTUNE_PROFILE_KEY))!)).not.toHaveProperty('profileConsent')
})
