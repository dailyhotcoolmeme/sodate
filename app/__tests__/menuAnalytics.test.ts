import AsyncStorage from '@react-native-async-storage/async-storage'
import { track } from '../lib/analytics'

const mockInsert = jest.fn()
jest.mock('../lib/supabase', () => ({ supabase: { from: () => ({ insert: mockInsert }) } }))
jest.mock('expo-constants', () => ({ expoConfig: { version: '1.3.0' } }))

beforeEach(() => {
  jest.useFakeTimers()
  mockInsert.mockClear()
})
afterEach(() => {
  jest.runOnlyPendingTimers()
  jest.useRealTimers()
})

it('uses one device ID when the first home visit and app open run together', async () => {
  await Promise.all([track('app_open'), track('menu_view', { menu: 'dating' })])
  jest.advanceTimersByTime(3000)
  const rows = mockInsert.mock.calls[0][0]
  expect(rows.map((r: any) => r.event_type)).toEqual(['app_open', 'menu_view'])
  expect(rows[1].menu).toBe('dating')
  expect(rows[1].app_version).toBe('1.3.0')
  expect(rows[1].device_id).toEqual(rows[0].device_id)
  expect(rows[0].device_id).not.toBe('unknown')
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1)
})

it.each(['dating', 'socialing'] as const)('pairs %s views and clicks once and flushes on apply', async menu => {
  const data = { menu, eventId: 'event', companyId: 'company' }
  await track('event_view', { ...data, properties: { title: 'title' } })
  await track('event_apply_click', { ...data, properties: { kind: 'apply' } })
  expect(mockInsert).toHaveBeenCalledTimes(1)
  const rows = mockInsert.mock.calls[0][0]
  expect(rows.map((r: any) => r.event_type)).toEqual(['event_view', 'item_view', 'event_apply_click', 'outlink_click'])
  expect(rows.every((r: any) => r.menu === menu && r.event_id === 'event')).toBe(true)
  expect(rows[1].properties.title).toBe('title')
  jest.advanceTimersByTime(3000)
  expect(mockInsert).toHaveBeenCalledTimes(1)
})

it('does not duplicate standalone place and board details', async () => {
  await track('item_view', { menu: 'board' })
  await track('item_view', { menu: 'honsul' })
  await track('outlink_click', { menu: 'honsul' })
  expect(mockInsert.mock.calls[0][0].map((r: any) => r.menu)).toEqual(['board', 'honsul', 'honsul'])
})
