import React from 'react'
import { render, fireEvent, waitFor } from '@testing-library/react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import * as Notifications from 'expo-notifications'
import RootLayout from '../app/_layout'
import OnboardingScreen from '../app/onboarding'

const mockRouter = { replace: jest.fn(), push: jest.fn() }
jest.mock('expo-router', () => {
  const Stack = () => null
  Stack.Screen = () => null
  return { Stack, useRouter: () => mockRouter }
})
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn().mockResolvedValue(undefined) }))
jest.mock('expo-notifications', () => ({ getLastNotificationResponseAsync: jest.fn() }))
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }))
jest.mock('expo-navigation-bar', () => ({ setStyle: jest.fn() }))
jest.mock('expo-system-ui', () => ({ setBackgroundColorAsync: jest.fn().mockResolvedValue(undefined) }))
jest.mock('expo-splash-screen', () => ({ preventAutoHideAsync: jest.fn().mockResolvedValue(undefined), hideAsync: jest.fn().mockResolvedValue(undefined) }))
jest.mock('react-native-keyboard-controller', () => ({ KeyboardProvider: require('react-native').View }))
jest.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: require('react-native').View, useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('@/lib/initAds', () => ({ runPostOnboardingSetup: jest.fn() }))
jest.mock('@/stores/themeStore', () => ({ useThemeStore: () => ({ isDark: false, colors: { background: '#fff' }, load: jest.fn() }) }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ background: '#fff' }) }))
jest.mock('@/stores/startupStore', () => ({ useStartupStore: { getState: () => ({ done: jest.fn() }) } }))
jest.mock('@/hooks/usePushNotification', () => ({ usePushNotification: jest.fn() }))
jest.mock('@/lib/supabase', () => ({ isSupabaseConfigured: true }))
jest.mock('@/lib/appUpdates', () => ({ initAppUpdateChecker: jest.fn(), setUpdateHold: jest.fn() }))
jest.mock('@/components/ProfileSheet', () => () => null)

beforeEach(() => {
  jest.clearAllMocks()
  ;(AsyncStorage.getItem as jest.Mock).mockResolvedValue('true')
  ;(Notifications.getLastNotificationResponseAsync as jest.Mock).mockResolvedValue(null)
})

it('opens the dating home on an ordinary cold start', async () => {
  render(<RootLayout />)
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'))
  expect(mockRouter.replace).not.toHaveBeenCalledWith('/board')
})

it('keeps first-install onboarding before the home', async () => {
  ;(AsyncStorage.getItem as jest.Mock).mockResolvedValue(null)
  render(<RootLayout />)
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/onboarding'))
  expect(mockRouter.replace).not.toHaveBeenCalledWith('/')
})

it('does not overwrite the destination of an event notification', async () => {
  ;(Notifications.getLastNotificationResponseAsync as jest.Mock).mockResolvedValue({ notification: { request: { content: { data: { event_id: 'selected-event' } } } } })
  render(<RootLayout />)
  await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/event/selected-event'))
  expect(mockRouter.replace).not.toHaveBeenCalledWith('/')
})

it('opens the dating home after finishing or skipping onboarding', async () => {
  const screen = render(<OnboardingScreen />)
  fireEvent.press(screen.getByText('건너뛰기'))
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'))
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('sodate-onboarding-done', 'true')
})
