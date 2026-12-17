import React from 'react'
import { Dimensions, Linking, TouchableOpacity } from 'react-native'
import { act, fireEvent, render } from '@testing-library/react-native'
import BannerCarousel from '../components/BannerCarousel'

const mockScrollTo = jest.fn()
const mockTrack = jest.fn()
let mockBlur: (() => void) | undefined
let mockRows: any[] = []
jest.mock('react-native/Libraries/Components/ScrollView/ScrollView', () => ({
  __esModule: true,
  default: require('react').forwardRef((props: any, ref: any) => {
    require('react').useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }))
    return require('react').createElement(require('react-native').View, props)
  }),
}))
jest.mock('expo-image', () => ({ Image: require('react-native').Image }))
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: (callback: any) => require('react').useEffect(() => {
    mockBlur = callback()
    return mockBlur
  }, [callback]),
}))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ primary: '#f59', border: '#ddd' }) }))
jest.mock('@/lib/analytics', () => ({ track: (...args: any[]) => mockTrack(...args) }))
jest.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ eq: () => Promise.resolve({ data: mockRows }) }) }) } }))

const width = Dimensions.get('window').width - 32
const tools = { id: 'tools', image_url: 'https://example.com/tools.webp', target_type: 'url', target_value: 'https://toolshere.app/ko' }
const dotdot = { id: 'dotdot', image_url: 'https://example.com/compat.png', target_type: 'url', target_value: 'https://dotdot.today/#compat' }
beforeEach(() => { jest.useFakeTimers(); mockScrollTo.mockClear(); mockTrack.mockClear(); mockRows = []; mockBlur = undefined })
afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks() })
async function setup(rows: any[]) {
  mockRows = rows
  const screen = render(<BannerCarousel menu="board" />)
  await act(async () => {})
  return screen
}
function tick() { act(() => jest.advanceTimersByTime(5000)) }

it('leaves no empty slot or timer when there are no active banners', async () => {
  const screen = await setup([])
  expect(screen.toJSON()).toBeNull()
  tick()
  expect(mockScrollTo).not.toHaveBeenCalled()
})
it('shows one banner without a carousel and opens its registered destination', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  const screen = await setup([dotdot])
  expect(screen.queryByTestId('banner-carousel')).toBeNull()
  tick()
  expect(mockScrollTo).not.toHaveBeenCalled()
  fireEvent.press(screen.UNSAFE_getByType(TouchableOpacity))
  expect(open).toHaveBeenCalledWith('https://dotdot.today/#compat')
})
it('always advances left and silently resets at the duplicate instead of sliding backwards', async () => {
  const screen = await setup([tools, dotdot])
  const scroll = screen.getByTestId('banner-carousel')
  tick()
  expect(mockScrollTo).toHaveBeenLastCalledWith({ x: width, animated: true })
  fireEvent(scroll, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: width } } })
  tick()
  expect(mockScrollTo).toHaveBeenLastCalledWith({ x: 2 * width, animated: true })
  fireEvent(scroll, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 2 * width } } })
  expect(mockScrollTo).toHaveBeenLastCalledWith({ x: 0, animated: false })
  tick()
  expect(mockScrollTo).toHaveBeenLastCalledWith({ x: width, animated: true })
  expect(mockScrollTo.mock.calls.filter(([call]) => call.animated).every(([call]) => call.x > 0)).toBe(true)
  expect(mockTrack.mock.calls.filter(([type]) => type === 'banner_impression')).toHaveLength(2)
})
it('pauses automatic movement while dragging and starts a fresh interval after settling', async () => {
  const screen = await setup([tools, dotdot])
  const scroll = screen.getByTestId('banner-carousel')
  fireEvent(scroll, 'scrollBeginDrag')
  tick()
  expect(mockScrollTo).not.toHaveBeenCalled()
  fireEvent(scroll, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: width } } })
  tick()
  expect(mockScrollTo).toHaveBeenLastCalledWith({ x: 2 * width, animated: true })
})
it('does not move when the user leaves the tab', async () => {
  await setup([tools, dotdot])
  act(() => mockBlur?.())
  tick()
  expect(mockScrollTo).not.toHaveBeenCalled()
})
