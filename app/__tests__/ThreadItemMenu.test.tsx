import React from 'react'
import { Modal, Platform, Text } from 'react-native'
import { act, fireEvent, render } from '@testing-library/react-native'
import ThreadItemMenu, { type ThreadMenuTarget } from '../components/ThreadItemMenu'
import { deletePost, deleteComment, report } from '../lib/board'
import { blockAuthor } from '../lib/boardIdentity'

jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 24 }) }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ surface: '#fff', error: '#f44', textPrimary: '#111' }) }))
jest.mock('@/lib/board', () => ({ deletePost: jest.fn(), deleteComment: jest.fn(), report: jest.fn() }))
jest.mock('@/lib/boardIdentity', () => ({ blockAuthor: jest.fn() }))
jest.mock('../components/AppSpinner', () => () => null)
jest.mock('../components/ReportSheet', () => ({ board }: any) => {
  const { Text } = require('react-native')
  return <Text>신고 대상 {board.type}:{board.id}</Text>
})
const other: ThreadMenuTarget = { type: 'post', id: 'post1', nickname: '작성자', ownerToken: 'owner', mine: false }
beforeEach(() => { jest.clearAllMocks(); Platform.OS = 'android' })
function setup(target = other) {
  const close = jest.fn(), changed = jest.fn(), removed = jest.fn()
  return { close, changed, removed, ...render(<ThreadItemMenu target={target} onClose={close} onChanged={changed} onRemoved={removed} />) }
}
it('shows only relevant actions and opens reporting directly', async () => {
  const screen = setup()
  expect(screen.queryByText('글 보기')).toBeNull()
  expect(screen.getByText('닫기')).toBeTruthy()
  expect(screen.queryByText('수정')).toBeNull()
  expect(screen.queryByText('첨부 신고')).toBeNull()
  fireEvent.press(screen.getByText('신고'))
  expect(screen.getByText('신고 대상 post:post1')).toBeTruthy()
  expect(screen.close).not.toHaveBeenCalled()
})
it.each(['backdrop', 'android-back', 'accessibility-escape'])('dismisses without mutation via %s', async (method) => {
  const screen = setup()
  if (method === 'backdrop') fireEvent.press(screen.getByLabelText('메뉴 바깥 영역 닫기'))
  else if (method === 'android-back') act(() => screen.UNSAFE_getByType(Modal).props.onRequestClose())
  else fireEvent(screen.getByLabelText('메뉴 바깥 영역 닫기').parent!, 'accessibilityEscape')
  expect(screen.close).toHaveBeenCalledTimes(1)
  expect(deletePost).not.toHaveBeenCalled()
  expect(blockAuthor).not.toHaveBeenCalled()
})
it('waits for iOS native dismissal before presenting the report sheet', () => {
  Platform.OS = 'ios'
  const screen = setup({ ...other, hasAttachments: true })
  fireEvent.press(screen.getByText('첨부 신고'))
  expect(screen.queryByText('신고 대상 content:post1')).toBeNull()
  const modal = screen.UNSAFE_getByType(Modal)
  expect(modal.props.visible).toBe(false)
  act(() => { modal.props.onDismiss(); modal.props.onDismiss() })
  expect(screen.getByText('신고 대상 content:post1')).toBeTruthy()
})
it('edits only own items after the menu closes', () => {
  const edit = jest.fn()
  const screen = setup({ ...other, mine: true, onEdit: edit })
  expect(screen.queryByText('신고')).toBeNull()
  fireEvent.press(screen.getByText('수정'))
  expect(screen.close).toHaveBeenCalledTimes(1)
  expect(edit).toHaveBeenCalledTimes(1)
})
it.each(['post', 'comment'] as const)('confirms %s deletion once and refreshes only after success', async (type) => {
  let finish: any
  const api = type === 'post' ? deletePost : deleteComment
  ;(api as jest.Mock).mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const screen = setup({ ...other, type, mine: true, replyCount: 3 })
  fireEvent.press(screen.getByText('삭제'))
  expect(api).not.toHaveBeenCalled()
  if (type === 'comment') expect(screen.getByText('이 답글에 달린 답글 3개도 함께 삭제됩니다')).toBeTruthy()
  fireEvent.press(screen.getByText('삭제하기'))
  fireEvent.press(screen.getByText('삭제하기'))
  expect(api).toHaveBeenCalledTimes(1)
  expect(screen.changed).not.toHaveBeenCalled()
  await act(async () => finish({ ok: true }))
  expect(screen.changed).toHaveBeenCalledTimes(1)
  expect(screen.removed).toHaveBeenCalledTimes(1)
})
it('keeps a failed deletion open and cancellable', async () => {
  ;(deletePost as jest.Mock).mockRejectedValue(new Error('offline'))
  const screen = setup({ ...other, mine: true })
  fireEvent.press(screen.getByText('삭제'))
  await act(async () => fireEvent.press(screen.getByText('삭제하기')))
  expect(screen.getByText('연결을 확인하고 다시 시도해주세요')).toBeTruthy()
  expect(screen.changed).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText('닫기'))
  expect(screen.close).toHaveBeenCalledTimes(1)
})
it('reports and blocks the selected author only after confirmation', async () => {
  ;(report as jest.Mock).mockResolvedValue({ ok: true })
  const screen = setup()
  fireEvent.press(screen.getByText('작성자 차단'))
  expect(report).not.toHaveBeenCalled()
  expect(blockAuthor).not.toHaveBeenCalled()
  await act(async () => fireEvent.press(screen.getByText('차단하기')))
  expect(report).toHaveBeenCalledWith('post', 'post1', '사용자 차단')
  expect(blockAuthor).toHaveBeenCalledWith('owner', '작성자')
  expect(screen.changed).toHaveBeenCalledTimes(1)
})
it('does not claim a completed block when the required report failed', async () => {
  ;(report as jest.Mock).mockResolvedValue({ error: '신고 실패' })
  const screen = setup()
  fireEvent.press(screen.getByText('작성자 차단'))
  await act(async () => fireEvent.press(screen.getByText('차단하기')))
  expect(screen.getByText('신고 실패')).toBeTruthy()
  expect(blockAuthor).not.toHaveBeenCalled()
  expect(screen.changed).not.toHaveBeenCalled()
})
