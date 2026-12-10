import { renderHook, waitFor, act } from '@testing-library/react-native'
import { useMainMessages } from '../hooks/useMainMessages'
let mockRows: any[] = [], mockError = false
jest.mock('expo-router', () => ({ useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]) }))
jest.mock('@/lib/boardIdentity', () => ({ getBlockedAuthors: async () => [{ key: 'blocked' }] }))
jest.mock('@/lib/supabase', () => ({ supabase: { from: () => {
  const conditions: any[] = []; let count = 20
  const result = () => ({ data: mockRows.filter(row => conditions.every(([key, value]) => row[key] === value)).slice(0, count), error: mockError ? {} : null })
  const query: any = { select: () => query, eq: (key: string, value: any) => { conditions.push([key, value]); return query }, order: () => query,
    limit: (value: number) => { count = value; return Promise.resolve(result()) },
    maybeSingle: () => { const r = result(); return Promise.resolve({ ...r, data: r.data[0] ?? null }) } }
  return query
} } }))
const row = (id: string, extra = {}) => ({ id, owner_token: id, nickname: id, content: id, is_active: true, is_notice: false, content_hidden: false, post_kind: 'post', ...extra })
beforeEach(() => { mockRows = []; mockError = false })
it('reads real public posts and excludes notices, hidden, removed, legacy messages and blocked authors', async () => {
  mockRows = [row('visible'), row('notice', { is_notice: true }), row('hidden', { content_hidden: true }), row('removed', { is_active: false }), row('legacy', { post_kind: 'home_message' }), row('blocked')]
  const screen = renderHook(() => useMainMessages()); await waitFor(() => expect(screen.result.current.loading).toBe(false))
  expect(screen.result.current.posts.map(p => p.id)).toEqual(['visible'])
})
it('places the confirmed newly saved post first even when outside the recent window, without duplicates', async () => {
  mockRows = Array.from({ length: 21 }, (_, i) => row(String(i)))
  const screen = renderHook(() => useMainMessages()); await waitFor(() => expect(screen.result.current.loading).toBe(false))
  await act(async () => { await screen.result.current.refetch('20') })
  expect(screen.result.current.posts[0].id).toBe('20'); expect(screen.result.current.posts).toHaveLength(10)
  mockRows = [row('20'), ...mockRows.filter(p => p.id !== '20')]
  await act(async () => { await screen.result.current.refetch() }); expect(screen.result.current.posts.filter(p => p.id === '20')).toHaveLength(1)
  mockRows[0].is_active = false; await act(async () => { await screen.result.current.refetch() }); expect(screen.result.current.posts.some(p => p.id === '20')).toBe(false)
})
it('reports failed reads instead of inventing an empty feed or a saved post', async () => {
  mockError = true
  const screen = renderHook(() => useMainMessages()); await waitFor(() => expect(screen.result.current.loading).toBe(false))
  expect(screen.result.current.error).toBe(true); expect(screen.result.current.posts).toEqual([])
  mockError = false; mockRows = [row('recovered')]
  await act(async () => { await screen.result.current.refetch() }); expect(screen.result.current.error).toBe(false); expect(screen.result.current.posts[0].id).toBe('recovered')
})
