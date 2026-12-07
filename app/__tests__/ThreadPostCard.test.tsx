import React from 'react'
import { Alert } from 'react-native'
import { deletePost } from '../lib/board'
import { render, waitFor, fireEvent, act } from '@testing-library/react-native'
import ThreadPostCard from '../components/ThreadPostCard'

const mockPush = jest.fn()
let mockMine: string[] = []
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('expo-image', () => ({ Image: 'Image' }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ textPrimary: '#111' }) }))
jest.mock('@/lib/avatars', () => ({ getAvatar: () => null }))
jest.mock('@/lib/board', () => ({ vote: jest.fn(), toggleScrap: jest.fn(), deletePost: jest.fn() }))
jest.mock('@/lib/boardIdentity', () => ({ getMyVotes: async () => ({}), getScrappedIds: async () => new Set(), getMyPostIds: async () => mockMine }))
jest.mock('../components/PostHtmlView', () => {
  const { Text } = require('react-native')
  return ({ content }: { content: string }) => <Text testID="original-body">{content}</Text>
})

it('renders the exact submitted body without a stale title', async () => {
  const content = '요새 로소 아직 유행인거 맞아? 소개팅도 이젠\n부담스럽...\n\n'
  const post: any = { id: '1', nickname: '수줍은귤38', title: '요새 로소 아직 유행인거 맞아?', content, content_below: '<p><strong>첨부 아래</strong></p>', upvotes: 0, comment_count: 0, created_at: new Date().toISOString() }
  const screen = render(<ThreadPostCard post={post} onBlock={jest.fn()} onBusy={jest.fn()} onReply={jest.fn()} onChanged={jest.fn()} />)
  await waitFor(() => expect(screen.getAllByTestId('original-body')).toHaveLength(2))
  expect(screen.queryByText(post.title)).toBeNull()
  expect(screen.getAllByTestId('original-body')[0].props.children).toBe(content)
  expect(screen.getAllByTestId('original-body')[0].props.numberOfLines).toBeUndefined()
  expect(screen.getAllByTestId('original-body')[1].props.children).toBe(post.content_below)
  expect(screen.queryByText('더보기')).toBeNull()
})


it('shows edit/delete only for own posts, confirms deletion and refreshes on success', async () => {
  mockMine = ['mine']
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  const changed = jest.fn(), busy = jest.fn()
  const post: any = { id: 'mine', nickname: '나', title: '기존 제목', content: '수정 본문', upvotes: 0, comment_count: 0, created_at: new Date().toISOString() }
  const screen = render(<ThreadPostCard post={post} onBlock={jest.fn()} onBusy={busy} onReply={jest.fn()} onChanged={changed} />)
  await act(async () => {})
  fireEvent.press(screen.getByLabelText('글 메뉴'))
  let buttons = alert.mock.calls.at(-1)![2]!
  expect(buttons.map(b => b.text)).toEqual(['수정', '삭제', '취소'])
  buttons[0].onPress!()
  expect(mockPush).toHaveBeenCalledWith('/board/write?id=mine')
  buttons[1].onPress!()
  expect(deletePost).not.toHaveBeenCalled()
  buttons = alert.mock.calls.at(-1)![2]!
  expect(buttons.map(b => b.text)).toEqual(['취소', '삭제'])
  ;(deletePost as jest.Mock).mockResolvedValueOnce({ ok: true })
  await act(async () => { await buttons[1].onPress!() })
  expect(deletePost).toHaveBeenCalledWith('mine')
  expect(changed).toHaveBeenCalledTimes(1)
  expect(busy.mock.calls).toEqual([[true], [false]])
  alert.mockRestore()
  mockMine = []
})

it('does not show edit/delete for another author', async () => {
  mockMine = []
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  const post: any = { id: 'other', nickname: '다른 작성자', content: '글', upvotes: 0, created_at: new Date().toISOString() }
  const screen = render(<ThreadPostCard post={post} onBlock={jest.fn()} onBusy={jest.fn()} onReply={jest.fn()} onChanged={jest.fn()} />)
  await act(async () => {})
  fireEvent.press(screen.getByLabelText('글 메뉴'))
  expect(alert.mock.calls.at(-1)![2]!.map(b => b.text)).toEqual(['글 보기', '신고', '작성자 차단', '취소'])
  alert.mockRestore()
})

it('retains the post and clears the saving state when deletion fails', async () => {
  mockMine = ['mine']
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  const changed = jest.fn(), busy = jest.fn()
  const post: any = { id: 'mine', nickname: '나', content: '글', upvotes: 0, created_at: new Date().toISOString() }
  const screen = render(<ThreadPostCard post={post} onBlock={jest.fn()} onBusy={busy} onReply={jest.fn()} onChanged={changed} />)
  await act(async () => {})
  fireEvent.press(screen.getByLabelText('글 메뉴'))
  alert.mock.calls.at(-1)![2]![1].onPress!()
  ;(deletePost as jest.Mock).mockRejectedValueOnce(new Error('offline'))
  await act(async () => { await alert.mock.calls.at(-1)![2]![1].onPress!() })
  expect(changed).not.toHaveBeenCalled()
  expect(busy.mock.calls).toEqual([[true], [false]])
  expect(alert.mock.calls.at(-1)![0]).toBe('알림')
  alert.mockRestore()
  mockMine = []
})
