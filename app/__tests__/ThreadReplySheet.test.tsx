import React from 'react'
import { AppAlert as Alert } from '../lib/appAlert'
import { render, fireEvent, act, waitFor } from '@testing-library/react-native'
import ThreadReplySheet from '../components/ThreadReplySheet'
import { createComment } from '../lib/board'
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 20 }) }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ primary: '#EA6491' }) }))
jest.mock('@/lib/reviewIdentity', () => ({ ensureNickname: async () => '내 닉네임' }))
jest.mock('@/lib/board', () => ({ createComment: jest.fn() }))
jest.mock('../components/LoadingOverlay', () => () => null)
const post: any = { id: 'post', nickname: '작성자', content: '원래 글' }
beforeEach(() => jest.clearAllMocks())
it('posts to the selected thread once and closes only after success', async () => {
  let finish: any
  ;(createComment as jest.Mock).mockImplementation(() => new Promise(r => { finish = r }))
  const sent = jest.fn()
  const screen = render(<ThreadReplySheet post={post} onClose={jest.fn()} onSent={sent} />)
  await waitFor(() => expect(screen.getByText('내 닉네임')).toBeTruthy())
  fireEvent.changeText(screen.getByLabelText('답글 내용'), ' 답글\n두 번째 줄 ')
  fireEvent.press(screen.getByLabelText('답글 게시'))
  fireEvent.press(screen.getByLabelText('답글 게시'))
  expect(createComment).toHaveBeenCalledTimes(1)
  expect(createComment).toHaveBeenCalledWith({ postId: 'post', parentId: null, nickname: '내 닉네임', content: '답글\n두 번째 줄', isSecret: false })
  expect(sent).not.toHaveBeenCalled()
  await act(async () => finish({ id: 'new' }))
  expect(sent).toHaveBeenCalledTimes(1)
})
it('retains the draft on failure and asks before discarding it', async () => {
  ;(createComment as jest.Mock).mockResolvedValue({ error: '서버 오류' })
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
  const close = jest.fn(), sent = jest.fn()
  const screen = render(<ThreadReplySheet post={post} onClose={close} onSent={sent} />)
  await waitFor(() => expect(screen.getByText('내 닉네임')).toBeTruthy())
  fireEvent.changeText(screen.getByLabelText('답글 내용'), '작성 중')
  await act(async () => fireEvent.press(screen.getByLabelText('답글 게시')))
  expect(screen.getByLabelText('답글 내용').props.value).toBe('작성 중')
  expect(sent).not.toHaveBeenCalled()
  fireEvent.press(screen.getByLabelText('취소'))
  expect(close).not.toHaveBeenCalled()
  alert.mock.calls.at(-1)![2]![1].onPress!()
  expect(close).toHaveBeenCalledTimes(1)
  alert.mockRestore()
})

it('keeps the original parent and secret visibility for a private reply', async () => {
  ;(createComment as jest.Mock).mockResolvedValue({ id: 'reply' })
  const screen = render(<ThreadReplySheet post={post} parentId="parent" isSecret onClose={jest.fn()} onSent={jest.fn()} />)
  await waitFor(() => expect(screen.getByText('내 닉네임')).toBeTruthy())
  fireEvent.changeText(screen.getByLabelText('답글 내용'), '비밀 답글')
  await act(async () => fireEvent.press(screen.getByLabelText('답글 게시')))
  expect(createComment).toHaveBeenCalledWith(expect.objectContaining({ parentId: 'parent', isSecret: true }))
})
