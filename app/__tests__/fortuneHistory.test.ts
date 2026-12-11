import AsyncStorage from '@react-native-async-storage/async-storage'
import { recordFortuneRead, flushFortuneReads, FORTUNE_OUTBOX_KEY } from '../lib/fortuneHistory'
import { calculateLoveFortune } from '../lib/loveFortune'

const mockInsert = jest.fn()
jest.mock('../lib/supabase', () => ({ supabase: { from: () => ({ insert: (...args: unknown[]) => mockInsert(...args) }) } }))
jest.mock('../lib/analytics', () => ({ getAnalyticsContext: async () => ({ device_id: 'test-device', session_id: 'test-session', platform: 'ios' }) }))
const card = calculateLoveFortune({ birthday: '1996-05-21', gender: 'female', calendar: 'solar', leapMonth: false, birthTime: '12:30', region: 'seoul' }, '2026-12-11')

beforeEach(async () => { await flushFortuneReads(); await AsyncStorage.clear(); mockInsert.mockReset(); mockInsert.mockResolvedValue({ error: null }) })
it('sends only public result fields and excludes profile, gender palette and birth pillars', async () => {
  await recordFortuneRead({ ...card, birthday: '1996-05-21', gender: 'female', region: 'seoul' } as typeof card)
  await flushFortuneReads()
  const row = mockInsert.mock.calls[0][0]
  expect(row.event_type).toBe('fortune_view')
  expect(row.properties).toEqual({ date: card.date, score: card.score, title: card.title, description: card.description, action: card.action, tags: card.tags, calculation_version: card.version })
  for (const key of ['birthday', 'gender', 'region', 'birthTime', 'palette', 'basis', 'element']) expect(row.properties).not.toHaveProperty(key)
  expect(JSON.stringify(row)).not.toContain('1996-05-21')
  expect(await AsyncStorage.getItem(FORTUNE_OUTBOX_KEY)).toBeNull()
})
it('keeps failed requests and retries with the same id instead of losing or duplicating the read', async () => {
  mockInsert.mockResolvedValue({ error: { code: 'NETWORK_ERROR' } })
  await recordFortuneRead(card); await flushFortuneReads()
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
  await recordFortuneRead(card)
  for (let i = 0; i < 10 && !finish; i++) await Promise.resolve()
  await recordFortuneRead({ ...card, score: 90 })
  finish({ error: null }); await flushFortuneReads()
  expect(mockInsert).toHaveBeenCalledTimes(2)
  expect(mockInsert.mock.calls[0][0].id).not.toBe(mockInsert.mock.calls[1][0].id)
  expect(await AsyncStorage.getItem(FORTUNE_OUTBOX_KEY)).toBeNull()
})
