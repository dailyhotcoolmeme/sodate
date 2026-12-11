import React from 'react'
import { act, render } from '@testing-library/react-native'
import AppPopup from '@/components/AppPopup'
import { initAppUpdateChecker } from '@/lib/appUpdates'
import * as Updates from 'expo-updates'
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 24 }) }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('expo-updates', () => ({ isEnabled: true, checkForUpdateAsync: jest.fn(), fetchUpdateAsync: jest.fn(), reloadAsync: jest.fn() }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({ primary: '#EA6491', surface: '#fff', error: '#f44' }) }))
it('keeps an update pending while any profile, avatar or reply popup remains open', async () => {
  ;(globalThis as any).__DEV__ = false
  jest.mocked(Updates.checkForUpdateAsync).mockResolvedValue({ isAvailable: true } as any)
  jest.mocked(Updates.fetchUpdateAsync).mockResolvedValue({} as any)
  jest.mocked(Updates.reloadAsync).mockResolvedValue(undefined as never)
  const frames = (profile: boolean, avatar: boolean) => <>
    <AppPopup visible={profile} title="프로필 설정" onClose={() => {}}>{null}</AppPopup>
    <AppPopup visible={avatar} title="프로필 이미지" onClose={() => {}}>{null}</AppPopup>
  </>
  const screen = render(frames(true, true))
  let stop!: () => void
  try {
    await act(async () => { stop = initAppUpdateChecker() })
    expect(Updates.fetchUpdateAsync).toHaveBeenCalledTimes(1)
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
    screen.rerender(frames(false, true))
    await act(async () => {})
    expect(Updates.reloadAsync).not.toHaveBeenCalled()
    screen.rerender(frames(false, false))
    await act(async () => {})
    expect(Updates.reloadAsync).toHaveBeenCalledTimes(1)
  } finally { screen.unmount(); stop?.(); (globalThis as any).__DEV__ = true }
})
