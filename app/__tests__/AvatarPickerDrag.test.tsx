import React, { useState } from 'react'
import { Animated, Button, ScrollView, View } from 'react-native'
import { act, fireEvent, render, waitFor } from '@testing-library/react-native'
import AvatarPicker from '../components/AvatarPicker'
import EventSearchModal from '../components/EventSearchModal'
import { useAvatarStore } from '../stores/avatarStore'

jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View, KeyboardController: { dismiss: jest.fn(async () => {}) } }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 20, bottom: 24 }) }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ surface: '#fff', primary: '#EA6491' }) }))
jest.mock('expo-image', () => ({ Image: 'Image' }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('@/lib/eventSearchHistory', () => ({ getRecentSearches: async () => Array.from({ length: 20 }, (_, i) => `검색어 ${i}`), removeRecentSearch: jest.fn(), clearRecentSearches: jest.fn() }))
jest.mock('../components/AppSpinner', () => () => null)

beforeEach(() => {
  jest.useFakeTimers()
  useAvatarStore.getState().setAvatarId('bitti_13')
  for (const kind of ['spring', 'timing'] as const) {
    jest.spyOn(Animated, kind).mockImplementation((value: any, config: any) => ({ start: (callback?: any) => { value.setValue(config.toValue); callback?.({ finished: true }) }, stop: jest.fn(), reset: jest.fn() }))
  }
})
afterEach(() => { act(() => jest.runOnlyPendingTimers()); jest.useRealTimers(); jest.restoreAllMocks() })

function touch(y: number, time: number) {
  return { nativeEvent: { pageY: y, timestamp: time, touches: [{ pageY: y }] }, touchHistory: { numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0, mostRecentTimeStamp: time, touchBank: [{ touchActive: true,
      startPageX: 20, startPageY: 20, startTimeStamp: 1,
      currentPageX: 20, currentPageY: y, currentTimeStamp: time,
      previousPageX: 20, previousPageY: 20, previousTimeStamp: 1 }] } }
}

it('drags the actual 30-character popup from expanded to middle to closed, reopens expanded, and still selects a profile', async () => {
  const close = jest.fn()
  function Screen() {
    const [visible, setVisible] = useState(true)
    return <View><Button title="프로필 열기" onPress={() => setVisible(true)} /><AvatarPicker visible={visible} onClose={() => { close(); setVisible(false) }} /></View>
  }
  const screen = render(<Screen />)
  await act(async () => {})
  expect(screen.getByLabelText('프로필 이미지 30')).toBeTruthy()
  fireEvent(screen.getByLabelText('팝업 바깥 영역 닫기').parent!, 'layout', { nativeEvent: { layout: { height: 800 } } })
  fireEvent(screen.getByTestId('sheet-header'), 'layout', { nativeEvent: { layout: { height: 70 } } })
  fireEvent(screen.getByTestId('sheet-scroll'), 'contentSizeChange', 360, 900)
  const sheet = screen.getByTestId('bottom-sheet')
  act(() => {
    sheet.props.onStartShouldSetResponderCapture(touch(20, 1))
    fireEvent(screen.getByTestId('sheet-scroll'), 'touchStart', touch(20, 1))
    const moved = touch(140, 20)
    expect(sheet.props.onMoveShouldSetResponderCapture(moved)).toBe(true)
    sheet.props.onResponderGrant(moved)
    sheet.props.onResponderRelease(moved)
  })
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('중간 높이')
  expect(close).not.toHaveBeenCalled()
  expect(useAvatarStore.getState().avatarId).toBe('bitti_13')
  const title = screen.getByTestId('sheet-title-drag')
  act(() => {
    title.props.onStartShouldSetResponderCapture(touch(20, 30))
    title.props.onResponderGrant(touch(20, 30))
    title.props.onResponderMove(touch(140, 50))
    title.props.onResponderRelease(touch(140, 50))
  })
  expect(close).toHaveBeenCalledTimes(1)
  expect(screen.queryByTestId('bottom-sheet')).toBeNull()
  fireEvent.press(screen.getByText('프로필 열기'))
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('펼침')
  fireEvent.press(screen.getByLabelText('프로필 이미지 30'))
  expect(useAvatarStore.getState().avatarId).toBe('bitti_30')
  expect(close).toHaveBeenCalledTimes(2)
})

it('uses a single vertical scroll owner for the search popup even with many recent searches', async () => {
  const search = jest.fn(), close = jest.fn()
  const screen = render(<EventSearchModal visible onClose={close} onSearch={search} colors={{ surface: '#fff' } as any} />)
  await waitFor(() => expect(screen.getByText('검색어 19')).toBeTruthy())
  expect(screen.UNSAFE_getAllByType(ScrollView)).toHaveLength(1)
  fireEvent.press(screen.getByText('검색어 19'))
  expect(search).toHaveBeenCalledWith('검색어 19')
  expect(close).toHaveBeenCalledTimes(1)
})

it('does not give native ScrollView the gesture: list scrolling, top handoff, and dismissal share one responder', async () => {
  const close = jest.fn()
  const screen = render(<AvatarPicker visible onClose={close} />)
  await act(async () => {})
  fireEvent(screen.getByLabelText('팝업 바깥 영역 닫기').parent!, 'layout', { nativeEvent: { layout: { height: 800 } } })
  fireEvent(screen.getByTestId('sheet-header'), 'layout', { nativeEvent: { layout: { height: 70 } } })
  fireEvent(screen.getByTestId('sheet-scroll'), 'contentSizeChange', 360, 900)
  expect(screen.getByTestId('sheet-scroll').props.scrollEnabled).toBe(false)
  const drag = (dy: number) => act(() => {
    const sheet = screen.getByTestId('bottom-sheet')
    sheet.props.onStartShouldSetResponderCapture(touch(20, 1))
    fireEvent(screen.getByTestId('sheet-scroll'), 'touchStart', touch(20, 1))
    const moved = touch(20 + dy, 50)
    expect(sheet.props.onMoveShouldSetResponderCapture(moved)).toBe(true)
    sheet.props.onResponderGrant(moved)
    sheet.props.onResponderRelease(moved)
  })
  drag(-200)
  drag(50)
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('펼침')
  expect(close).not.toHaveBeenCalled()
  drag(230)
  expect(screen.getByLabelText('팝업 높이 조절').props.accessibilityValue.text).toBe('중간 높이')
  drag(120)
  expect(close).toHaveBeenCalledTimes(1)
  expect(useAvatarStore.getState().avatarId).toBe('bitti_13')
})
