import { renderHook, act, waitFor } from '@testing-library/react-native'
import { useBoardList } from '../hooks/useBoard'

const mockRequests: Array<(value: any) => void> = []
const mockFilters: any[] = []
let mockBlocked: Array<{ key: string }> = []
jest.mock('@/lib/supabase', () => ({ supabase: { from: () => {
  const query: any = {}
  for (const key of ['select', 'eq', 'or', 'order', 'range']) query[key] = () => query
  query.eq = (...args: any[]) => { mockFilters.push(args); return query }
  query.then = (onSuccess: any, onError: any) => new Promise((resolve) => mockRequests.push(resolve)).then(onSuccess, onError)
  return query
} } }))
jest.mock('@/lib/boardIdentity', () => ({ getBlockedAuthors: async () => mockBlocked }))
jest.mock('@/lib/board', () => ({ fetchSecretComments: jest.fn() }))

const post = (id: string, author = 'author') => ({ id, owner_token: author })
const response = (data: any[]) => ({ data, count: 60, error: null })

beforeEach(() => { mockRequests.length = 0; mockFilters.length = 0; mockBlocked = [] })

it('appends older posts without replacing earlier posts or duplicating boundary posts', async () => {
  const { result, rerender } = renderHook(({ page }: { page: number }) => useBoardList(page, '', true), { initialProps: { page: 0 } })
  await act(async () => { mockRequests.shift()!(response([post('a'), post('b')])) })
  rerender({ page: 1 })
  await act(async () => { mockRequests.shift()!(response([post('b'), post('c')])) })
  expect(result.current.posts.map((p) => p.id)).toEqual(['a', 'b', 'c'])
  rerender({ page: 0 })
  await act(async () => { mockRequests.shift()!(response([post('new'), post('a')])) })
  expect(result.current.posts.map((p) => p.id)).toEqual(['new', 'a'])
})

it('removes a mockBlocked author from all loaded pages', async () => {
  const { result, rerender } = renderHook(({ page }: { page: number }) => useBoardList(page, '', true), { initialProps: { page: 0 } })
  await act(async () => { mockRequests.shift()!(response([post('a', 'mockBlocked'), post('b')])) })
  mockBlocked = [{ key: 'mockBlocked' }]
  rerender({ page: 1 })
  await act(async () => { mockRequests.shift()!(response([post('c'), post('d', 'mockBlocked')])) })
  expect(result.current.posts.map((p) => p.id)).toEqual(['b', 'c'])
})

it('ignores a late response for an old search and retains the feed on load-more failure', async () => {
  const { result, rerender } = renderHook(({ page, search }: { page: number; search: string }) => useBoardList(page, search, true), { initialProps: { page: 0, search: '' } })
  const stale = mockRequests.shift()!
  rerender({ page: 0, search: '새 검색' })
  await act(async () => { mockRequests.shift()!(response([post('correct')])) })
  await act(async () => { stale(response([post('stale')])) })
  expect(result.current.posts.map((p) => p.id)).toEqual(['correct'])
  rerender({ page: 1, search: '새 검색' })
  await act(async () => { mockRequests.shift()!({ data: null, error: new Error('offline') }) })
  await waitFor(() => expect(result.current.error).toBe(true))
  expect(result.current.posts.map((p) => p.id)).toEqual(['correct'])
})

 it('excludes notices in the database query before pagination and counting', async () => {
  renderHook(() => useBoardList(0, '검색', true))
  expect(mockFilters).toContainEqual(['is_notice', false])
  await act(async () => { mockRequests.shift()!(response([])) })
})
