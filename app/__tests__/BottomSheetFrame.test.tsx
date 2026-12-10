import React from 'react'
import { Animated, Keyboard, Text, View } from 'react-native'
import { act, fireEvent, render } from '@testing-library/react-native'
import BottomSheetFrame from '../components/BottomSheetFrame'
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View, KeyboardController: { dismiss: jest.fn(async () => {}) } }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 24 }) }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ surface: '#fff' }) }))
jest.mock('../components/AppSpinner', () => () => null)
beforeEach(() => {
  jest.useFakeTimers()
  jest.spyOn(Animated, 'spring').mockImplementation((value: any, config: any) => ({ start: (cb?: any) => { value.setValue(config.toValue); cb?.({ finished: true }) }, stop: jest.fn(), reset: jest.fn() }))
  jest.spyOn(Animated, 'timing').mockImplementation((value: any, config: any) => ({ start: (cb?: any) => { value.setValue(config.toValue); cb?.({ finished: true }) }, stop: jest.fn(), reset: jest.fn() }))
})
afterEach(() => { act(() => jest.runOnlyPendingTimers()); jest.useRealTimers(); jest.restoreAllMocks() })
function setup(contentHeight: number, busy = false) {
  const close = jest.fn()
  const screen = render(<BottomSheetFrame title="테스트" onClose={close} busy={busy} footer={<View />}><Text>본문</Text></BottomSheetFrame>)
  fireEvent(screen.getByLabelText('팝업 바깥 영역 닫기').parent!, 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } })
  fireEvent(screen.getByTestId('sheet-header'), 'layout', { nativeEvent: { layout: { height: 70 } } })
  fireEvent(screen.getByTestId('sheet-footer'), 'layout', { nativeEvent: { layout: { height: 90 } } })
  fireEvent(screen.getByTestId('sheet-scroll'), 'contentSizeChange', 400, contentHeight)
  return { close, ...screen }
}
it('collapses before closing and can expand again without losing the content', () => {
  const screen = setup(650)
  const handle = screen.getByLabelText('팝업 높이 조절')
  fireEvent(handle, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } })
  expect(screen.close).not.toHaveBeenCalled()
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('중간 높이')
  fireEvent(handle, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } })
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('펼침')
  fireEvent(handle, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } })
  fireEvent(handle, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } })
  expect(screen.close).toHaveBeenCalledTimes(1)
  act(() => jest.runOnlyPendingTimers())
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('펼침')
  expect(screen.getByText('본문')).toBeTruthy()
})
it('uses 닫기 on the header and blocks dismissal while saving', () => {
  const screen = setup(100, true)
  fireEvent.press(screen.getByText('닫기'))
  fireEvent(screen.getByLabelText('팝업 높이 조절'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } })
  expect(screen.close).not.toHaveBeenCalled()
})

it('copies native layout values before React reuses the event', () => {
  const screen = setup(650)
  const header = screen.getByTestId('sheet-header')
  const footer = screen.getByTestId('sheet-footer')
  act(() => {
    const first: any = { nativeEvent: { layout: { height: 71 } } }
    const second: any = { nativeEvent: { layout: { height: 91 } } }
    header.props.onLayout(first)
    footer.props.onLayout(second)
    first.nativeEvent = null
    second.nativeEvent = null
  })
  expect(screen.getByText('본문')).toBeTruthy()
})

it('accepts a drag starting on the title, not only on the small handle', () => {
  const screen = setup(100)
  const title = screen.getByTestId('sheet-title-drag')
  act(() => {
    expect(title.props.onStartShouldSetResponderCapture(touch(20, 1))).toBe(true)
    title.props.onResponderGrant(touch(20, 1))
    title.props.onResponderMove(touch(140, 20))
    title.props.onResponderRelease(touch(140, 20))
  })
  expect(screen.close).toHaveBeenCalledTimes(1)
})

function touch(y: number, time: number) {
  return { nativeEvent: { touches: [{}] }, touchHistory: { numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0, mostRecentTimeStamp: time, touchBank: [{ touchActive: true,
      startPageX: 20, startPageY: 20, startTimeStamp: 1,
      currentPageX: 20, currentPageY: y, currentTimeStamp: time,
      previousPageX: 20, previousPageY: 20, previousTimeStamp: 1 }] } }
}


it('dismisses an open keyboard and the short sheet in the same downward title drag', () => {
  let show: () => void = () => {}
  jest.spyOn(Keyboard, 'addListener').mockImplementation((event: any, callback: any) => {
    if (event === 'keyboardDidShow' || event === 'keyboardWillShow') show = callback
    return { remove: jest.fn() } as any
  })
  const screen = setup(100)
  act(() => show())
  const title = screen.getByTestId('sheet-title-drag')
  act(() => {
    title.props.onStartShouldSetResponderCapture(touch(20, 1))
    title.props.onResponderGrant(touch(20, 1))
    title.props.onResponderMove(touch(140, 20))
    title.props.onResponderRelease(touch(140, 20))
  })
  expect(require('react-native-keyboard-controller').KeyboardController.dismiss).toHaveBeenCalled()
  expect(screen.close).toHaveBeenCalledTimes(1)
})
