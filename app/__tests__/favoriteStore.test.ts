jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('expo-application', () => ({ getAndroidId: () => 'test-device' }))
import { supabase } from '@/lib/supabase'
import { useFavoriteStore } from '@/stores/favoriteStore'
import { usePlaceFavoriteStore } from '@/stores/placeFavoriteStore'

describe.each([
  ['일정', useFavoriteStore, 'set_favorite', 'p_event_id'],
  ['혼술바', usePlaceFavoriteStore, 'set_place_favorite', 'p_place_id'],
] as const)('%s favorites', (_, store, rpc, idKey) => {
  beforeEach(() => {
    jest.clearAllMocks()
    store.setState({ deviceId: 'test-device', favoriteIds: new Set(), loading: false })
  })
  it('sends one write for repeated taps while a save is pending, then permits removal', async () => {
    let finish!: (value: any) => void
    jest.mocked(supabase.rpc).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }) as any)
    const save = store.getState().toggle('a')
    await store.getState().toggle('a')
    expect(supabase.rpc).toHaveBeenCalledTimes(1)
    expect(supabase.rpc).toHaveBeenCalledWith(rpc, { p_device_id: 'test-device', [idKey]: 'a', p_on: true })
    expect(store.getState().favoriteIds.has('a')).toBe(true)
    finish({ error: null }); await save
    jest.mocked(supabase.rpc).mockResolvedValueOnce({ error: null } as any)
    await store.getState().toggle('a')
    expect(supabase.rpc).toHaveBeenLastCalledWith(rpc, { p_device_id: 'test-device', [idKey]: 'a', p_on: false })
    expect(store.getState().favoriteIds.has('a')).toBe(false)
  })
  it('rolls back only the failed item without overwriting a different successful save', async () => {
    let fail!: (value: any) => void
    jest.mocked(supabase.rpc).mockImplementationOnce(() => new Promise(resolve => { fail = resolve }) as any)
      .mockResolvedValueOnce({ error: null } as any)
    const first = store.getState().toggle('a')
    await store.getState().toggle('b')
    fail({ error: { message: 'offline' } }); await first
    expect([...store.getState().favoriteIds]).toEqual(['b'])
    jest.mocked(supabase.rpc).mockResolvedValueOnce({ error: null } as any)
    await store.getState().toggle('a')
    expect(store.getState().favoriteIds.has('a')).toBe(true)
  })
})
