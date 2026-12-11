import AsyncStorage from '@react-native-async-storage/async-storage'
import { recordFortuneRead, flushFortuneReads, FORTUNE_OUTBOX_KEY, fortuneProfileDetails } from '../lib/fortuneHistory'
import { calculateLoveFortune } from '../lib/loveFortune'

const mockInsert = jest.fn()
jest.mock('../lib/supabase', () => ({ supabase: { from: () => ({ insert: (...args: unknown[]) => mockInsert(...args) }) } }))
jest.mock('../lib/analytics', () => ({ getAnalyticsContext: async () => ({ device_id: 'test-device', session_id: 'test-session', platform: 'ios' }) }))
const card = calculateLoveFortune({ birthday: '1996-05-21', gender: 'female', calendar: 'solar', leapMonth: false, birthTime: '12:30', region: 'seoul' }, '2026-12-11')
const profile = { birthday: '1996-05-21', gender: 'female' as const, calendar: 'solar' as const, leapMonth: false, birthTime: '12:30', region: 'seoul' }

beforeEach(async () => { await flushFortuneReads(); await AsyncStorage.clear(); mockInsert.mockReset(); mockInsert.mockResolvedValue({ error: null }) })
it('records the four requested profile fields and excludes unrelated birth details', async () => {
  await recordFortuneRead({ ...card, birthday: '2001-01-01', gender: 'male', region: 'busan' } as typeof card, profile)
  await flushFortuneReads()
  const row = mockInsert.mock.calls[0][0]
  expect(row.event_type).toBe('fortune_view')
  expect(row.properties).toEqual({ date: card.date, score: card.score, title: card.title, description: card.description, action: card.action, tags: card.tags, calculation_version: card.version, ...fortuneProfileDetails(profile, card.date) })
  for (const key of ['region', 'birthTime', 'palette', 'basis', 'element', 'profile_consent_version', 'profile_consent_at']) expect(row.properties).not.toHaveProperty(key)
  expect(row.properties).toMatchObject({ birthday: '1996-05-21', gender: 'female', birth_region: '서울', age: 30 })
  expect(await AsyncStorage.getItem(FORTUNE_OUTBOX_KEY)).toBeNull()
})
it('keeps failed requests and retries with the same id instead of losing or duplicating the read', async () => {
  mockInsert.mockResolvedValue({ error: { code: 'NETWORK_ERROR' } })
  await recordFortuneRead(card, profile); await flushFortuneReads()
  const pending = JSON.parse((await AsyncStorage.getItem(FORTUNE_OUTBOX_KEY))!)
  expect(pending).toHaveLength(1)
  mockInsert.mockResolvedValue({ error: { code: '23505' } })
  await flushFortuneReads()
  expect(mockInsert.mock.calls.at(-1)![0].id).toBe(pending[0].id)
  expect(await AsyncStorage.getItem(FORTUNE_OUTBOX_KEY)).toBeNull()
})
it('preserves concurrent lookups while a previous request is in flight', async () => {
  let finish!: (result: unknown) => void
  mockInsert.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await recordFortuneRead(card, profile)
  for (let i = 0; i < 10 && !finish; i++) await Promise.resolve()
  await recordFortuneRead({ ...card, score: 90 }, profile)
  finish({ error: null }); await flushFortuneReads()
  expect(mockInsert).toHaveBeenCalledTimes(2)
  expect(mockInsert.mock.calls[0][0].id).not.toBe(mockInsert.mock.calls[1][0].id)
  expect(await AsyncStorage.getItem(FORTUNE_OUTBOX_KEY)).toBeNull()
})
it('uses the lookup date and converted solar birthday for full age, and preserves missing birth region', () => {
  expect(fortuneProfileDetails(profile, '2026-05-20').age).toBe(29)
  expect(fortuneProfileDetails(profile, '2026-05-21').age).toBe(30)
  const lunar = { ...profile, birthday: '2000-01-01', calendar: 'lunar' as const, region: null }
  expect(fortuneProfileDetails(lunar, '2026-02-04')).toMatchObject({ age: 25, birthday: '2000-01-01', birthday_calendar: 'lunar', birth_region: null })
  expect(fortuneProfileDetails(lunar, '2026-02-05').age).toBe(26)
})
