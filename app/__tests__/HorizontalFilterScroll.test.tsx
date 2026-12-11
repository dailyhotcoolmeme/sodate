import React from 'react'
import { PanResponder, Text, View } from 'react-native'
import { render, fireEvent } from '@testing-library/react-native'
import HorizontalFilterScrollView from '../components/HorizontalFilterScrollView'
import SwipeSegment from '../components/SwipeSegment'

const mockReplace = jest.fn()
jest.mock('expo-router', () => ({ useRouter: () => ({ replace: mockReplace }) }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ background: '#fff' }) }))
jest.mock('@/lib/boardEntry', () => ({ setBoardEntry: jest.fn() }))
afterEach(() => { jest.restoreAllMocks(); mockReplace.mockClear() })

it('lets a horizontal filter own its gesture and keeps the next body swipe available', () => {
  let handlers: any
  jest.spyOn(PanResponder, 'create').mockImplementation(config => { handlers = config; return { panHandlers: {} } })
  const screen = render(<SwipeSegment current="event"><HorizontalFilterScrollView testID="filter"><Text>긴 지역 필터</Text></HorizontalFilterScrollView><View /></SwipeSegment>)
  handlers.onStartShouldSetPanResponderCapture()
  fireEvent(screen.getByTestId('filter'), 'touchStart', { nativeEvent: { pageX: 200, pageY: 100 } })
  expect(handlers.onMoveShouldSetPanResponderCapture({}, { dx: -180, dy: 2 })).toBe(false)
  handlers.onPanResponderRelease({}, { dx: -180, dy: 2 }); expect(mockReplace).not.toHaveBeenCalled()
  fireEvent(screen.getByTestId('swipe-segment'), 'touchEnd', { nativeEvent: {} })
  handlers.onStartShouldSetPanResponderCapture()
  expect(handlers.onMoveShouldSetPanResponderCapture({}, { dx: -180, dy: 2 })).toBe(true)
  handlers.onPanResponderRelease({}, { dx: -180, dy: 2 }); expect(mockReplace).toHaveBeenCalledWith('/board')
})

it('works outside a screen swipe container and preserves touch callbacks for social and bar filters', () => {
  const touch = jest.fn(), screen = render(<HorizontalFilterScrollView testID="filter" onTouchStart={touch}><Text>소셜링·혼술바 필터</Text></HorizontalFilterScrollView>)
  fireEvent(screen.getByTestId('filter'), 'touchStart', { nativeEvent: { pageX: 180, pageY: 80 } })
  expect(touch).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId('filter').props.scrollEnabled).toBe(true)
})
