import { createPost, createComment, vote, toggleScrap, updatePost } from '../lib/board'
import { supabase } from '../lib/supabase'
import { getOrCreateToken, setLastNickname } from '../lib/reviewIdentity'
import { addMyPostId, addMyCommentId } from '../lib/boardIdentity'
import { useAvatarStore } from '../stores/avatarStore'
let mockAvatarId: string | null = 'bitti_26'
let mockHydrated = true
jest.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: jest.fn() } } }))
jest.mock('@/lib/reviewIdentity', () => ({ getOrCreateToken: jest.fn(), setLastNickname: jest.fn() }))
jest.mock('@/lib/boardIdentity', () => ({ addMyPostId: jest.fn(), addMyCommentId: jest.fn(), setMyVote: jest.fn(), setScrapped: jest.fn() }))
jest.mock('@/stores/avatarStore', () => ({ useAvatarStore: {
  getState: () => ({ avatarId: mockAvatarId }),
  persist: { hasHydrated: () => mockHydrated, rehydrate: jest.fn() },
} }))
const token = 'test-device-ownership-token'
beforeEach(() => {
  jest.clearAllMocks(); mockAvatarId = 'bitti_26'; mockHydrated = true
  ;(getOrCreateToken as jest.Mock).mockResolvedValue(token)
  ;(supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { post: { id: 'post-new' }, comment: { id: 'comment-new' } }, error: null })
})
it('retries a lost create response once with the same ownership, content and avatar', async () => {
  jest.useFakeTimers()
  try {
    ;(supabase.functions.invoke as jest.Mock).mockResolvedValueOnce({ data: null, error: { name: 'FunctionsFetchError', message: 'Failed to send a request' } })
    const pending = createPost({ nickname: '작성자', title: '제목', content: '본문' })
    await jest.runAllTimersAsync()
    expect(await pending).toEqual({ id: 'post-new' })
    const calls = (supabase.functions.invoke as jest.Mock).mock.calls
    expect(calls).toHaveLength(2)
    expect(calls[1]).toEqual(calls[0])
    expect(addMyPostId).toHaveBeenCalledTimes(1)
  } finally { jest.useRealTimers() }
})
it('does not retry a lost toggle response because that could undo a vote or scrap', async () => {
  ;(supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: { name: 'FunctionsFetchError', message: 'Network request failed' } })
  expect(await vote('p', 1)).toEqual({ error: expect.stringContaining('연결') })
  expect(await toggleScrap('p')).toEqual({ error: expect.stringContaining('연결') })
  expect(supabase.functions.invoke).toHaveBeenCalledTimes(2)
})
it('preserves server validation errors without retrying them', async () => {
  ;(supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { error: '입력 내용을 확인해주세요' }, error: { context: {}, message: 'HTTP 400' } })
  expect(await createComment({ postId: 'p', nickname: '작성자', content: '내용' })).toEqual({ error: '입력 내용을 확인해주세요' })
  expect(supabase.functions.invoke).toHaveBeenCalledTimes(1)
})
it.each(['bitti_26', 'bitti_30'])('uses the selected %s for both new posts and comments without losing ownership or comment options', async (id) => {
  mockAvatarId = id
  expect(await createPost({ nickname: '작성자', title: '제목', content: '<p>본문</p>' })).toEqual({ id: 'post-new' })
  expect(supabase.functions.invoke).toHaveBeenLastCalledWith('board', { body: { action: 'createPost', nickname: '작성자', title: '제목', content: '본문', avatarId: id, ownerToken: token } })
  expect(await createComment({ postId: 'thread', parentId: 'parent', nickname: '답글 작성자', content: '비밀 답글', isSecret: true })).toEqual({ id: 'comment-new' })
  expect(supabase.functions.invoke).toHaveBeenLastCalledWith('board', { body: { action: 'createComment', postId: 'thread', parentId: 'parent', nickname: '답글 작성자', content: '비밀 답글', isSecret: true, avatarId: id, ownerToken: token } })
  expect(addMyPostId).toHaveBeenCalledWith('post-new')
  expect(addMyCommentId).toHaveBeenCalledWith('comment-new')
})
it('waits for stored profile hydration instead of submitting the temporary random avatar', async () => {
  mockHydrated = false; mockAvatarId = 'bitti_01'
  let restore!: () => void
  ;(useAvatarStore.persist.rehydrate as jest.Mock).mockImplementation(() => new Promise<void>(resolve => { restore = () => { mockAvatarId = 'bitti_30'; mockHydrated = true; resolve() } }))
  const pending = createPost({ nickname: '작성자', title: '제목', content: '본문' })
  expect(getOrCreateToken).not.toHaveBeenCalled()
  expect(supabase.functions.invoke).not.toHaveBeenCalled()
  restore()
  await pending
  expect((supabase.functions.invoke as jest.Mock).mock.calls[0][1].body.avatarId).toBe('bitti_30')
})
it.each(['post', 'comment'])('captures the %s avatar before waiting for an owner token even if selection changes', async (kind) => {
  let finishToken!: (token: string) => void
  ;(getOrCreateToken as jest.Mock).mockImplementation(() => new Promise(resolve => { finishToken = resolve }))
  const pending = kind === 'post'
    ? createPost({ nickname: '작성자', title: '제목', content: '본문' })
    : createComment({ postId: 'thread', nickname: '작성자', content: '댓글' })
  await Promise.resolve()
  mockAvatarId = 'bitti_30'
  finishToken(token)
  await pending
  expect((supabase.functions.invoke as jest.Mock).mock.calls[0][1].body.avatarId).toBe('bitti_26')
})
it('leaves vote, scrap and update request bodies unchanged, without reading or hydrating an avatar', async () => {
  mockHydrated = false
  ;(supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: { my: 1, scrapped: true, ok: true }, error: null })
  await vote('post', 1); await toggleScrap('post'); await updatePost({ postId: 'post', content: '<p>수정</p>' })
  expect((supabase.functions.invoke as jest.Mock).mock.calls.map(call => call[1].body)).toEqual([
    { action: 'vote', postId: 'post', value: 1, ownerToken: token },
    { action: 'scrap', postId: 'post', ownerToken: token },
    { action: 'updatePost', postId: 'post', content: '수정', ownerToken: token },
  ])
  expect(useAvatarStore.persist.rehydrate).not.toHaveBeenCalled()
})
it('returns existing server errors without claiming ownership or saving a nickname', async () => {
  ;(supabase.functions.invoke as jest.Mock).mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: '요청을 처리하지 못했어요' }) } } })
  expect(await createPost({ nickname: '작성자', title: '제목', content: '본문' })).toEqual({ error: '요청을 처리하지 못했어요' })
  expect(addMyPostId).not.toHaveBeenCalled()
  expect(addMyCommentId).not.toHaveBeenCalled()
  expect(setLastNickname).not.toHaveBeenCalled()
})
it('does not send an avatar or a request if hydration fails, and can retry afterwards', async () => {
  mockHydrated = false
  ;(useAvatarStore.persist.rehydrate as jest.Mock).mockResolvedValue(undefined)
  await expect(createComment({ postId: 'thread', nickname: '작성자', content: '댓글' })).rejects.toThrow('프로필을 불러오지 못했어요')
  expect(supabase.functions.invoke).not.toHaveBeenCalled()
  mockHydrated = true
  expect(await createComment({ postId: 'thread', nickname: '작성자', content: '댓글' })).toEqual({ id: 'comment-new' })
})
