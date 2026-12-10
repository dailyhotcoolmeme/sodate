import React from 'react'
import { act, fireEvent, render } from '@testing-library/react-native'
import ReportSheet from '../components/ReportSheet'
import { report } from '../lib/board'
import { useAppAlertStore } from '../lib/appAlert'
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 24 }) }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ primary: '#EA6491', surface: '#fff', error: '#f44' }) }))
jest.mock('@/lib/board', () => ({ report: jest.fn() }))
jest.mock('@/lib/reviews', () => ({ reportReview: jest.fn() }))
jest.mock('@/lib/placeReviews', () => ({ reportPlaceReview: jest.fn() }))
jest.mock('../components/AppSpinner', () => () => null)
beforeEach(() => { jest.clearAllMocks(); useAppAlertStore.setState({ current: null, queue: [], dismissId: 0 }) })
function setup() {
  const close = jest.fn(), reported = jest.fn()
  return { close, reported, ...render(<ReportSheet visible reviewId={null} board={{ type: 'post', id: 'selected-post' }} onClose={close} onReported={reported} />) }
}
it('does not submit when the sheet is dismissed without a reason', () => {
  const screen = setup()
  fireEvent.press(screen.getByText('취소'))
  expect(report).not.toHaveBeenCalled()
  expect(screen.close).toHaveBeenCalledTimes(1)
})
it('submits the selected target and reason once, then confirms success in the same sheet', async () => {
  let finish: any
  ;(report as jest.Mock).mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const screen = setup()
  fireEvent.press(screen.getByText('스팸/광고'))
  fireEvent.press(screen.getByText('신고하기')); fireEvent.press(screen.getByText('신고하기'))
  expect(report).toHaveBeenCalledTimes(1)
  expect(report).toHaveBeenCalledWith('post', 'selected-post', '스팸/광고')
  await act(async () => finish({ ok: true }))
  expect(screen.getByText('신고 완료')).toBeTruthy()
  expect(screen.reported).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText('확인'))
  expect(screen.reported).toHaveBeenCalledWith(false)
  expect(screen.close).toHaveBeenCalledTimes(1)
})
it('retains the selected reason and releases the busy state after a failed request', async () => {
  ;(report as jest.Mock).mockRejectedValue(new Error('offline'))
  const screen = setup(); fireEvent.press(screen.getByText('허위 정보'))
  await act(async () => fireEvent.press(screen.getByText('신고하기')))
  expect(screen.getByText('연결을 확인하고 다시 시도해주세요')).toBeTruthy()
  expect(screen.reported).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText('취소')); expect(screen.close).toHaveBeenCalledTimes(1)
})
it('rejects empty custom detail and transmits only the entered detail', async () => {
  ;(report as jest.Mock).mockResolvedValue({ ok: true, already: true })
  const screen = setup(); fireEvent.press(screen.getByText('기타'))
  fireEvent.press(screen.getByText('신고하기')); expect(report).not.toHaveBeenCalled()
  fireEvent.changeText(screen.getByPlaceholderText('상세 사유를 입력해주세요 (2~200자)'), ' 확인한 신고 사유 ')
  await act(async () => fireEvent.press(screen.getByText('신고하기')))
  expect(report).toHaveBeenCalledWith('post', 'selected-post', '확인한 신고 사유')
  expect(screen.getByText('이미 신고한 대상입니다')).toBeTruthy()
  fireEvent.press(screen.getByText('확인'));expect(screen.reported).toHaveBeenCalledWith(true)
})
