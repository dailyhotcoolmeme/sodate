import React from 'react'
import { Keyboard, Modal, Platform, Text, StyleSheet } from 'react-native'
import { act, fireEvent, render } from '@testing-library/react-native'
import AppDialogHost from '../components/AppDialogHost'
import AppPopup from '../components/AppPopup'
import { AppAlert, blockRootAlerts, useAppAlertStore } from '../lib/appAlert'
import { confirmFavorite } from '../lib/confirmToggle'
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 24 }) }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ primary: '#EA6491', surface: '#fff', error: '#f44', textSecondary: '#666' }) }))
jest.mock('../components/AppSpinner', () => () => null)
beforeEach(() => { Platform.OS = 'android'; useAppAlertStore.setState({ current: null, queue: [], dismissId: 0, rootBlockers: 0 }) })
it('keeps the terms confirmation at the bottom even while the composer keyboard is closing', () => {
  const keyboard = jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true)
  const screen = render(<AppDialogHost />)
  act(() => AppAlert.alert('게시물 이용약관', '안내', [{ text: '동의하고 게시' }]))
  expect(screen.getByTestId('sheet-keyboard-frame').props.enabled).toBe(false)
  expect(StyleSheet.flatten(screen.getByTestId('sheet-overlay').props.style).flex).toBe(1)
  keyboard.mockRestore()
})
it.each(['android', 'ios'])('covers the entire screen for alerts and form popups on %s', (platform) => {
  Platform.OS = platform as typeof Platform.OS
  const screen = render(<AppDialogHost />)
  act(() => AppAlert.alert('확인', '안내'))
  expect(screen.UNSAFE_getByType(Modal).props).toMatchObject({ transparent: true, presentationStyle: 'overFullScreen', statusBarTranslucent: true, navigationBarTranslucent: true })
  screen.unmount()
  useAppAlertStore.setState({ current: null, queue: [], dismissId: 0, rootBlockers: 0 })
  const popup = render(<AppPopup visible title="프로필 설정" onClose={() => {}}><Text>내용</Text></AppPopup>)
  expect(popup.UNSAFE_getByType(Modal).props).toMatchObject({ transparent: true, presentationStyle: 'overFullScreen', statusBarTranslucent: true, navigationBarTranslucent: true })
})
it('opens terms as a secondary link without accepting or posting', () => {
  const screen = render(<AppDialogHost />), openTerms = jest.fn(), post = jest.fn()
  act(() => AppAlert.alert('게시물 이용약관', '게시물 운영규칙', [
    { text: '닫기', style: 'cancel' },
    { text: '이용약관 보기', variant: 'link', onPress: openTerms },
    { text: '동의하고 게시', onPress: post },
  ]))
  const link = screen.getByRole('button', { name: '이용약관 보기' })
  const accept = screen.getByRole('button', { name: '동의하고 게시' })
  expect(StyleSheet.flatten(link.props.style).backgroundColor).toBeUndefined()
  expect(StyleSheet.flatten(accept.props.style).backgroundColor).toBe('#EA6491')
  fireEvent.press(link)
  expect(openTerms).toHaveBeenCalledTimes(1)
  expect(post).not.toHaveBeenCalled()
})
it('runs favorite confirmation once and only after the selected action', () => {
  const screen = render(<AppDialogHost />), save = jest.fn()
  act(() => confirmFavorite(false, save))
  expect(screen.getByText('즐겨찾기에 담을까요?')).toBeTruthy()
  expect(save).not.toHaveBeenCalled()
  fireEvent.press(screen.getByText('담기'))
  expect(save).toHaveBeenCalledTimes(1)
})
it('outside dismissal cancels without saving or deleting anything', () => {
  const screen = render(<AppDialogHost />), destroy = jest.fn(), cancelled = jest.fn()
  act(() => AppAlert.alert('삭제', '삭제할까요?', [{ text: '취소', style: 'cancel', onPress: cancelled }, { text: '삭제하기', onPress: destroy }]))
  fireEvent.press(screen.getByLabelText('팝업 바깥 영역 닫기'))
  expect(cancelled).toHaveBeenCalledTimes(1)
  expect(destroy).not.toHaveBeenCalled()
  expect(useAppAlertStore.getState().current).toBeNull()
})
it('waits for iOS modal dismissal before running a navigation or mutation callback', () => {
  Platform.OS = 'ios'
  const screen = render(<AppDialogHost />), action = jest.fn()
  act(() => AppAlert.alert('확인', '계속할까요?', [{ text: '계속', onPress: action }]))
  const modal = screen.UNSAFE_getByType(Modal)
  fireEvent.press(screen.getByText('계속'))
  expect(action).not.toHaveBeenCalled()
  act(() => { modal.props.onDismiss(); modal.props.onDismiss() })
  expect(action).toHaveBeenCalledTimes(1)
})
it('displays a draft discard confirmation inside the current popup and preserves its parent on cancel', () => {
  const close = jest.fn()
  const screen = render(<><AppDialogHost /><AppPopup visible title="답글" onClose={close}><Text>작성 중인 답글</Text></AppPopup></>)
  act(() => AppAlert.alert('작성 취소', '내용이 사라집니다', [{ text: '계속 쓰기', style: 'cancel' }, { text: '나가기', onPress: close }]))
  expect(useAppAlertStore.getState().current?.host).not.toBe('root')
  expect(screen.getByText('내용이 사라집니다')).toBeTruthy()
  fireEvent.press(screen.getAllByText('닫기').at(-1)!)
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByText('작성 중인 답글')).toBeTruthy()
  act(() => AppAlert.alert('작성 취소', '내용이 사라집니다', [{ text: '계속 쓰기', style: 'cancel' }, { text: '나가기', onPress: close }]))
  act(() => screen.UNSAFE_getByType(Modal).props.onRequestClose())
  expect(close).not.toHaveBeenCalled()
  expect(useAppAlertStore.getState().current).toBeNull()
})
it('queues notifications and preserves their callback order', () => {
  const screen = render(<AppDialogHost />), calls: string[] = []
  act(() => {
    AppAlert.alert('첫 번째', undefined, [{ text: '첫 확인', onPress: () => calls.push('first') }])
    AppAlert.alert('두 번째', undefined, [{ text: '둘째 확인', onPress: () => calls.push('second') }])
  })
  fireEvent.press(screen.getByText('첫 확인'))
  expect(screen.getByText('두 번째')).toBeTruthy()
  fireEvent.press(screen.getByText('둘째 확인'))
  expect(calls).toEqual(['first', 'second'])
})

it('defers error feedback until a native loading modal is fully dismissed', () => {
  const screen = render(<AppDialogHost />)
  let release!: () => void
  act(() => { release = blockRootAlerts(); AppAlert.alert('실패', '다시 시도해주세요') })
  expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(false)
  expect(useAppAlertStore.getState().current?.title).toBe('실패')
  act(() => { release(); release() })
  expect(screen.UNSAFE_getByType(Modal).props.visible).toBe(true)
  expect(useAppAlertStore.getState().rootBlockers).toBe(0)
})
