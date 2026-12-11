import React from 'react'
import { fireEvent, render } from '@testing-library/react-native'
import TopBar from '@/components/TopBar'
const mockRouter = { back: jest.fn(), push: jest.fn(), replace: jest.fn(), dismissTo: jest.fn() }
let mockPathname = '/my'
const mockNotifications = { unread: 3, refreshUnread: jest.fn() }
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, usePathname: () => mockPathname }))
jest.mock('expo-image', () => ({ Image: 'Image' }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 24 }) }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => require('../constants/colors').LightColors }))
jest.mock('@/stores/notificationStore', () => ({ useNotificationStore: (select: any) => select(mockNotifications) }))
beforeEach(() => { jest.clearAllMocks(); mockPathname = '/my' })
it('shows the current logo and notifications without the retired menu or two-tab switch', () => {
  const screen = render(<TopBar />)
  expect(screen.getByLabelText('소개팅모아 홈')).toBeTruthy()
  expect(screen.getByLabelText('알림')).toBeTruthy()
  expect(screen.queryByText('설정')).toBeNull()
  expect(screen.queryByRole('switch')).toBeNull()
  expect(screen.queryByText('내 정보')).toBeNull()
  expect(mockNotifications.refreshUnread).toHaveBeenCalledTimes(1)
})
it('keeps search, notification preparation and navigation intact', () => {
  const search = jest.fn(), prepare = jest.fn()
  const screen = render(<TopBar onSearchPress={search} onBeforeNavigate={prepare} />)
  fireEvent.press(screen.getByLabelText('검색')); expect(search).toHaveBeenCalledTimes(1)
  fireEvent.press(screen.getByLabelText('알림'))
  expect(prepare).toHaveBeenCalledTimes(1)
  expect(mockRouter.push).toHaveBeenCalledWith('/notifications')
})
it('preserves the community logo destination and unsaved-draft navigation guard', () => {
  mockPathname = '/board/post-id'
  let proceed!: () => void
  const screen = render(<TopBar onBeforeLeave={callback => { proceed = callback }} />)
  fireEvent.press(screen.getByLabelText('소개팅모아 홈'))
  expect(mockRouter.replace).not.toHaveBeenCalled()
  proceed(); expect(mockRouter.replace).toHaveBeenCalledWith('/board')
})
it('preserves the explicit socialing or bar logo destination and detail back button', () => {
  const custom = jest.fn(), screen = render(<TopBar onLogoPress={custom} showBack />)
  fireEvent.press(screen.getByLabelText('소개팅모아 홈')); expect(custom).toHaveBeenCalledTimes(1)
  fireEvent.press(screen.getByLabelText('뒤로')); expect(mockRouter.back).toHaveBeenCalledTimes(1)
})
it('returns legal pages to My when no previous native-stack entry exists', () => {
  const screen = render(<TopBar showBack title="개인정보처리방침" backTo="/my" />)
  fireEvent.press(screen.getByRole('button', { name: '뒤로' }))
  expect(mockRouter.dismissTo).toHaveBeenCalledWith('/my')
  expect(mockRouter.back).not.toHaveBeenCalled()
})
it('dismisses any repeated legal entries back to My in one action', () => {
  const screen = render(<TopBar showBack title="이용약관" backTo="/my" />)
  fireEvent.press(screen.getByRole('button', { name: '뒤로' }))
  expect(mockRouter.dismissTo).toHaveBeenCalledWith('/my')
  expect(mockRouter.back).not.toHaveBeenCalled()
  expect(mockRouter.replace).not.toHaveBeenCalled()
})
