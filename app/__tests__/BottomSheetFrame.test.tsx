import React from 'react'
import { Animated, Keyboard, Platform, Text, View, StyleSheet } from 'react-native'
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
function setup(contentHeight: number, busy = false, title = '테스트') {
  const close = jest.fn()
  const screen = render(<BottomSheetFrame title={title} onClose={close} busy={busy} footer={<View />}><Text>본문</Text></BottomSheetFrame>)
  fireEvent(screen.getByTestId('sheet-keyboard-frame'), 'layout', { nativeEvent: { layout: { width: 400, height: 800 } } })
  fireEvent(screen.getByTestId('sheet-header'), 'layout', { nativeEvent: { layout: { height: 70 } } })
  fireEvent(screen.getByTestId('sheet-footer'), 'layout', { nativeEvent: { layout: { height: 90 } } })
  fireEvent(screen.getByTestId('sheet-scroll'), 'contentSizeChange', 400, contentHeight)
  return { close, ...screen }
}
it('keeps the backdrop and touch blocker outside the height-changing keyboard frame', () => {
  const screen = setup(100)
  const root = screen.getByTestId('sheet-overlay')
  const keyboardFrame = screen.getByTestId('sheet-keyboard-frame')
  const ancestors: string[] = []
  let parent = screen.getByLabelText('팝업 바깥 영역 닫기').parent
  while (parent) { if (parent.props.testID) ancestors.push(parent.props.testID); parent = parent.parent }
  expect(ancestors).toContain('sheet-overlay')
  expect(ancestors).not.toContain('sheet-keyboard-frame')
  fireEvent(keyboardFrame, 'layout', { nativeEvent: { layout: { width: 400, height: 480 } } })
  expect(StyleSheet.flatten(root.props.style)).toMatchObject({ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' })
  expect(StyleSheet.flatten(root.props.style).height).toBeUndefined()
  fireEvent.press(screen.getByLabelText('팝업 바깥 영역 닫기'))
  expect(screen.close).toHaveBeenCalledTimes(1)
})

it('releases Android keyboard height after dismissing the keyboard', () => {
  const originalOS = Platform.OS
  Platform.OS = 'android'
  const events: Record<string, () => void> = {}
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false)
  const subscribe = Keyboard.addListener.bind(Keyboard)
  jest.spyOn(Keyboard, 'addListener').mockImplementation((name: any, callback: any) => {
    events[name] = callback
    return subscribe(name, callback)
  })
  const screen = setup(100)
  expect(screen.getByTestId('sheet-keyboard-frame').props.enabled).toBe(false)
  act(() => events.keyboardDidShow())
  expect(screen.getByTestId('sheet-keyboard-frame').props.enabled).toBe(true)
  act(() => events.keyboardDidHide())
  expect(screen.getByTestId('sheet-keyboard-frame').props.enabled).toBe(false)
  expect(StyleSheet.flatten(screen.getByTestId('sheet-keyboard-frame').props.style).flex).toBe(1)
  Platform.OS = originalOS
})

it('detects a keyboard already open when an Android input sheet mounts', () => {
  const originalOS = Platform.OS
  Platform.OS = 'android'
  jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true)
  const screen = setup(100)
  expect(screen.getByTestId('sheet-keyboard-frame').props.enabled).toBe(true)
  Platform.OS = originalOS
})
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

it('still dismisses after a committed close when the visual animation is interrupted', () => {
  jest.spyOn(Animated, 'timing').mockImplementation(() => ({ start: (callback?: any) => callback?.({ finished: false }), stop: jest.fn(), reset: jest.fn() }))
  const screen = setup(100)
  fireEvent(screen.getByLabelText('팝업 높이 조절'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } })
  expect(screen.close).toHaveBeenCalledTimes(1)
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

it.each(['title', 'handle'])('accepts a native touch drag starting on the %s', (area) => {
  const screen = setup(100)
  const title = area === 'title' ? screen.getByTestId('sheet-title-drag') : screen.getByLabelText('팝업 높이 조절')
  act(() => {
    expect(title.props.onStartShouldSetResponderCapture(touch(20, 1))).toBe(true)
    title.props.onResponderGrant(touch(20, 1))
    title.props.onResponderMove(touch(140, 20))
    title.props.onResponderRelease(touch(140, 20))
  })
  expect(screen.close).toHaveBeenCalledTimes(1)
})

function touch(y: number, time: number) {
  return { nativeEvent: { pageY: y, timestamp: time, touches: [{ pageY: y }] }, touchHistory: { numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0, mostRecentTimeStamp: time, touchBank: [{ touchActive: true,
      startPageX: 20, startPageY: 20, startTimeStamp: 1,
      currentPageX: 20, currentPageY: y, currentTimeStamp: time,
      previousPageX: 20, previousPageY: 20, previousTimeStamp: 1 }] } }
}

it.each(['title', 'handle'])('tracks %s using public page coordinates without PanResponder touch-history internals', (area) => {
  const screen = setup(100)
  const target = area === 'title' ? screen.getByTestId('sheet-title-drag') : screen.getByLabelText('팝업 높이 조절')
  const event = (pageY: number, timestamp: number) => ({ nativeEvent: { pageY, timestamp } })
  act(() => {
    expect(target.props.onStartShouldSetResponderCapture(event(20, 1))).toBe(true)
    target.props.onResponderGrant(event(20, 1))
    target.props.onResponderMove(event(80, 20))
    target.props.onResponderMove(event(140, 40))
    target.props.onResponderRelease(event(140, 45))
  })
  expect(screen.close).toHaveBeenCalledTimes(1)
})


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

it('counts the downward body movement that occurred before ScrollView handed over the responder', () => {
  const screen = setup(100, false, '프로필 이미지')
  const sheet = screen.getByTestId('bottom-sheet')
  const list = screen.getByTestId('sheet-scroll')
  act(() => {
    sheet.props.onStartShouldSetResponderCapture(touch(20, 1))
    fireEvent(list, 'touchStart', touch(20, 1))
    const moved = touch(140, 20)
    expect(sheet.props.onMoveShouldSetResponderCapture(moved)).toBe(true)
    // Native PanResponder resets dy to zero on grant. No second move is required.
    sheet.props.onResponderGrant(moved)
    sheet.props.onResponderRelease(moved)
  })
  expect(screen.close).toHaveBeenCalledTimes(1)
})

it('lets the body yield its gesture and disables native scrolling while the sheet is dragged', () => {
  const screen = setup(650)
  expect(screen.getByTestId('sheet-scroll').props.disableScrollViewPanResponder).toBe(true)
  const sheet = screen.getByTestId('bottom-sheet')
  act(() => {
    sheet.props.onStartShouldSetResponderCapture(touch(20, 1))
    fireEvent(screen.getByTestId('sheet-scroll'), 'touchStart', touch(20, 1))
    sheet.props.onMoveShouldSetResponderCapture(touch(140, 20))
    sheet.props.onResponderGrant(touch(140, 20))
  })
  expect(screen.getByTestId('sheet-scroll').props.scrollEnabled).toBe(false)
  act(() => sheet.props.onResponderRelease(touch(140, 20)))
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('중간 높이')
  expect(screen.getByTestId('sheet-scroll').props.scrollEnabled).toBe(true)
  expect(screen.close).not.toHaveBeenCalled()
})

it('hands a scrolled list over at the top in the same gesture, without counting the consumed scroll distance', () => {
  const screen = setup(650)
  const sheet = screen.getByTestId('bottom-sheet'), list = screen.getByTestId('sheet-scroll')
  act(() => {
    fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 80 } } })
    sheet.props.onStartShouldSetResponderCapture(touch(20, 1))
    fireEvent(list, 'touchStart', touch(20, 1))
    expect(sheet.props.onMoveShouldSetResponderCapture(touch(60, 10))).toBe(false)
    fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 0 } } })
    const moved = touch(170, 20)
    expect(sheet.props.onMoveShouldSetResponderCapture(moved)).toBe(true)
    sheet.props.onResponderGrant(moved)
    sheet.props.onResponderRelease(moved)
  })
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('중간 높이')
  expect(screen.close).not.toHaveBeenCalled()
})

it('does not collapse for a slow gesture mostly consumed by scrolling, or steal footer button gestures', () => {
  const screen = setup(650)
  const sheet = screen.getByTestId('bottom-sheet'), list = screen.getByTestId('sheet-scroll')
  act(() => {
    fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 100 } } })
    sheet.props.onStartShouldSetResponderCapture(touch(20, 1))
    fireEvent(list, 'touchStart', touch(20, 1))
    fireEvent.scroll(list, { nativeEvent: { contentOffset: { y: 0 } } })
    const moved = touch(140, 1000)
    expect(sheet.props.onMoveShouldSetResponderCapture(moved)).toBe(true)
    sheet.props.onResponderGrant(moved)
    sheet.props.onResponderRelease(moved)
  })
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('펼침')
  expect(screen.close).not.toHaveBeenCalled()
  act(() => {
    sheet.props.onStartShouldSetResponderCapture(touch(20, 30))
    fireEvent(screen.getByTestId('sheet-footer'), 'touchStart')
    expect(sheet.props.onMoveShouldSetResponderCapture(touch(140, 40))).toBe(false)
  })
})
