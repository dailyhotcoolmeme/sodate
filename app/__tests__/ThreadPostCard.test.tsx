import React from 'react'
import { render, waitFor, fireEvent, act } from '@testing-library/react-native'
import ThreadPostCard from '../components/ThreadPostCard'
import { useAppAlertStore } from '../lib/appAlert'
import { toggleScrap } from '../lib/board'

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
  const post: any = { id: '1', nickname: '수줍은귤38', title: '요새 로소 아직 유행인거 맞아?', board_tags: {label:'예전 말머리'}, content, content_below: '<p><strong>첨부 아래</strong></p>', upvotes: 0, comment_count: 0, created_at: new Date().toISOString() }
  const screen = render(<ThreadPostCard post={post} onBlock={jest.fn()} onBusy={jest.fn()} onReply={jest.fn()} onMenu={jest.fn()} />)
  await waitFor(() => expect(screen.getAllByTestId('original-body')).toHaveLength(2))
  expect(screen.queryByText(post.title)).toBeNull()
  expect(screen.queryByText('예전 말머리')).toBeNull()
  expect(screen.getAllByTestId('original-body')[0].props.children).toBe(content)
  expect(screen.getAllByTestId('original-body')[0].props.numberOfLines).toBeUndefined()
  expect(screen.getAllByTestId('original-body')[1].props.children).toBe(post.content_below)
  expect(screen.queryByText('더보기')).toBeNull()
})


it.each([true, false])('opens the shared menu with resolved ownership (%s)', async (mine) => {
  mockMine = mine ? ['1'] : []
  const menu = jest.fn()
  const post: any = { id: '1', nickname: '작성자', content: '글', upvotes: 0, created_at: new Date().toISOString() }
  const screen = render(<ThreadPostCard post={post} onBlock={jest.fn()} onBusy={jest.fn()} onReply={jest.fn()} onMenu={menu} />)
  await act(async () => {})
  fireEvent.press(screen.getByLabelText('글 메뉴'))
  expect(menu).toHaveBeenCalledWith(mine)
  expect(mockPush).not.toHaveBeenCalled()
  mockMine = []
})

it('requires the same scrap confirmation in the feed before changing it', async () => {
  useAppAlertStore.setState({ current: null, queue: [], dismissId: 0 })
  ;(toggleScrap as jest.Mock).mockResolvedValue({ scrapped: true })
  const post: any = { id: 'scrap-post', nickname: '작성자', content: '글', upvotes: 0, created_at: new Date().toISOString() }
  const screen = render(<ThreadPostCard post={post} onBlock={jest.fn()} onBusy={jest.fn()} onReply={jest.fn()} onMenu={jest.fn()} />)
  await act(async () => {})
  fireEvent.press(screen.getByLabelText('스크랩'))
  expect(toggleScrap).not.toHaveBeenCalled()
  const request = useAppAlertStore.getState().current!
  expect(request.title).toBe('스크랩')
  await act(async () => { await request.buttons.find(b => b.text === '스크랩')!.onPress!() })
  expect(toggleScrap).toHaveBeenCalledWith('scrap-post')
  expect(screen.getByLabelText('스크랩 해제')).toBeTruthy()
  useAppAlertStore.setState({ current: null, queue: [] })
})
