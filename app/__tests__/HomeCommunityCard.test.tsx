import React from 'react'
import { render, fireEvent, act } from '@testing-library/react-native'
import HomeCommunityCard from '../components/HomeCommunityCard'
const mockPush = jest.fn(), mockRefetch = jest.fn(), mockPosted = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }))
jest.mock('@/lib/participation', () => ({isParticipationUnlocked:(status:any)=>!!status?.unlocked}))
jest.mock('@expo/vector-icons', () => ({Ionicons:'Icon'}))
jest.mock('@/components/EventListItem', () => ({event}:any) => {const{Text}=require('react-native');return <Text>{event.title}</Text>})
jest.mock('@/hooks/useColors', () => ({ useColors: () => require('../constants/colors').LightColors }))
jest.mock('@/hooks/useMainMessages', () => ({ useMainMessages: () => {
  const [posts, setPosts] = require('react').useState([{ id: 'other', nickname: '다른 사람', content: '긴장되지만 가보려고요' }])
  return { posts, loading: false, error: false, refetch: async (id?: string) => { mockRefetch(id); if (id) setPosts([{ id, nickname: '나', content: '내가 방금 남긴 한마디' }, ...posts]) } }
} }))
jest.mock('@/components/ThreadPostCard', () => ({ post, onReply, onMenu }: any) => {
  const { Text, View } = require('react-native'); return <View><Text>{post.content}</Text><Text onPress={onReply}>답글-{post.id}</Text><Text onPress={() => onMenu(false)}>메뉴-{post.id}</Text></View>
})
jest.mock('@/components/BoardComposer', () => ({ onSent, submitLabel }: any) => { const { Text } = require('react-native'); return <Text onPress={() => onSent('saved-id')}>{submitLabel}</Text> })
jest.mock('@/components/ThreadItemMenu', () => ({ target }: any) => { const { Text } = require('react-native'); return <Text>신고·차단-{target.id}</Text> })
jest.mock('@/components/ThreadReplySheet', () => ({ post }: any) => { const { Text } = require('react-native'); return <Text>답글창-{post.id}</Text> })
jest.mock('@/components/AppSpinner', () => () => null)
jest.mock('@/components/LoadingOverlay', () => () => null)
const participation: any = { status: { day: '2026-12-10', requiresFirstPost: true, unlocked: false, question: { id: 'q', question: '질문', options: [] } }, loading: false, error: '', postPending: false, refresh: jest.fn(), vote: jest.fn(), posted: mockPosted }
beforeEach(() => { jest.clearAllMocks(); mockPosted.mockResolvedValue(true) })
it('reads other people and publishes in place, then retains the messages and composer after unlocking', async () => {
  const screen = render(<HomeCommunityCard participation={participation} requiresUnlock />)
  expect(screen.getByText('긴장되지만 가보려고요')).toBeTruthy()
  await act(async () => fireEvent.press(screen.getByText('등록하고 소개팅 더 보기')))
  expect(mockRefetch).toHaveBeenCalledWith('saved-id'); expect(mockPosted).toHaveBeenCalledTimes(1)
  expect(screen.getByText('내가 방금 남긴 한마디')).toBeTruthy(); expect(mockPush).not.toHaveBeenCalled()
  screen.rerender(<HomeCommunityCard participation={{ ...participation, status: { ...participation.status, requiresFirstPost: false, unlocked: true } }} requiresUnlock={false} />)
  expect(screen.getByText('내가 방금 남긴 한마디')).toBeTruthy(); expect(screen.getByText('익명으로 남기기')).toBeTruthy()
})
it('provides reply and moderation without navigating to the community tab', () => {
  const screen = render(<HomeCommunityCard participation={participation} requiresUnlock />)
  fireEvent.press(screen.getByText('답글-other')); expect(screen.getByText('답글창-other')).toBeTruthy()
  fireEvent.press(screen.getByText('메뉴-other')); expect(screen.getByText('신고·차단-other')).toBeTruthy(); expect(mockPush).not.toHaveBeenCalled()
})
it('leads with the unlock action, previews real upcoming events, and shows one recent message until expanded', async () => {
  const next:any=[{id:'5',title:'실제 다음 일정'},{id:'6',title:'실제 그다음 일정'}],confirmed=jest.fn()
  const screen=render(<HomeCommunityCard participation={participation} requiresUnlock nextEvents={next} onConfirmed={confirmed}/>)
  expect(screen.getByText('소개팅이 더 있어요')).toBeTruthy();expect(screen.getByText('한마디 하나 남기면 아래 일정이 열려요')).toBeTruthy()
  const preview=screen.getByTestId('locked-next-events');expect(preview.findAllByProps({pointerEvents:'none'}).length).toBeGreaterThan(0)
  expect(screen.getByText('실제 다음 일정',{includeHiddenElements:true})).toBeTruthy();expect(screen.getByText('실제 그다음 일정',{includeHiddenElements:true})).toBeTruthy()
  await act(async()=>fireEvent.press(screen.getByText('등록하고 소개팅 더 보기')));expect(confirmed).toHaveBeenCalledTimes(1)
  expect(screen.getByText('내가 방금 남긴 한마디')).toBeTruthy();expect(screen.queryByText('긴장되지만 가보려고요')).toBeNull()
  fireEvent.press(screen.getByText('한마디 더 보기'));expect(screen.getByText('긴장되지만 가보려고요')).toBeTruthy()
  screen.rerender(<HomeCommunityCard participation={{...participation,status:{...participation.status,unlocked:true}}} requiresUnlock={false} nextEvents={next}/>)
  expect(screen.queryByTestId('locked-next-events')).toBeNull()
})
it('never continues to the next event when post confirmation fails', async()=>{
 mockPosted.mockResolvedValue(false);const confirmed=jest.fn(),screen=render(<HomeCommunityCard participation={participation} requiresUnlock onConfirmed={confirmed}/>);
 await act(async()=>fireEvent.press(screen.getByText('등록하고 소개팅 더 보기')));expect(confirmed).not.toHaveBeenCalled()
})
