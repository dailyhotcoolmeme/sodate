import React from 'react'
import { render, fireEvent, waitFor, act, within } from '@testing-library/react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import MyScreen from '../app/my/index'
import { useProfileStore } from '../stores/profileStore'
import * as identity from '../lib/reviewIdentity'
import { AppAlert } from '../lib/appAlert'
import { useFortuneStore } from '../stores/fortuneStore'
import { Linking } from 'react-native'
const mockRefresh = jest.fn()
const mockNotifications = { unread: 0, refreshUnread: jest.fn() }
jest.mock('@/stores/notificationStore', () => ({ useNotificationStore: (selector: any) => selector(mockNotifications) }))
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), navigate: jest.fn(), setParams: jest.fn() }
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, usePathname: () => '/my', useLocalSearchParams: () => ({}), useFocusEffect: (effect: any) => require('react').useEffect(effect, [effect]) }))
jest.mock('react-native-keyboard-controller', () => ({ KeyboardAvoidingView: require('react-native').View }))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 24 }) }))
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }))
jest.mock('expo-image', () => ({ Image: 'Image' }))
jest.mock('@/hooks/useColors', () => ({ useColors: () => require('../constants/colors').LightColors }))
jest.mock('@/stores/themeStore', () => ({ useThemeStore: () => ({ isDark: false, toggle: jest.fn() }) }))
jest.mock('@/hooks/useFavorites', () => ({ useFavoriteEvents: () => ({ events: [], refetch: mockRefresh }) }))
jest.mock('@/stores/placeFavoriteStore', () => ({ usePlaceFavorites: () => ({ favoriteIds: [] }) }))
jest.mock('@/hooks/useBoard', () => ({ useMyPosts: () => ({ posts: [], refetch: mockRefresh }), useMyComments: () => ({ comments: [], refetch: mockRefresh }) }))
jest.mock('@/components/AvatarPicker', () => () => null)
jest.mock('@/components/AppSpinner', () => () => null)
beforeEach(async () => {
  jest.clearAllMocks()
  jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined)
  await useProfileStore.persist.rehydrate()
  useProfileStore.setState({ myAge: 28, myGender: 'female' })
  await identity.setLastNickname('기존이름')
})
afterEach(() => jest.restoreAllMocks())
it('preserves the approved My menus and destinations while excluding own reviews', async () => {
  const screen = render(<MyScreen />)
  await waitFor(() => expect(screen.getByText('기존이름')).toBeTruthy())
  for (const [label, destination] of [
    ['즐겨찾기', '/favorites'], ['최근 본 기록', '/my/recent'],
    ['내가 쓴 글·댓글', '/board/mine'], ['스크랩한 글', '/my/scraps'],
    ['차단 목록', '/board/blocked'], ['알림 설정', '/alerts'],
    ['개인정보처리방침', '/privacy'], ['이용약관', '/terms'],
  ]) {
    fireEvent.press(screen.getByText(label))
    const navigate = ['/privacy', '/terms'].includes(destination) ? mockRouter.navigate : mockRouter.push
    expect(navigate).toHaveBeenLastCalledWith(destination)
  }
  for (const label of ['오늘의 연애운', '다크 모드', '제휴문의', '버전', '운세 계산 출처']) {
    expect(screen.getByText(label)).toBeTruthy()
  }
  expect(screen.queryByText('내가 쓴 후기')).toBeNull()
  fireEvent.press(screen.getByText('제휴문의'))
  expect(Linking.openURL).toHaveBeenCalledWith('https://moitbiz.com/partner')
})
it('opens the fortune input from My without requiring a home scroll or changing profile details', async () => {
  useFortuneStore.setState({ profile: null, viewedDay: null, loaded: true, error: '' })
  const screen = render(<MyScreen />)
  await waitFor(() => expect(screen.getByText('기존이름')).toBeTruthy())
  fireEvent.press(screen.getByText('오늘의 연애운'))
  expect(screen.getByLabelText('생년월일')).toBeTruthy()
  expect(screen.queryByLabelText('오늘 한마디')).toBeNull()
  fireEvent.press(screen.getByLabelText('닫기'))
  expect(screen.queryByTestId('bottom-sheet')).toBeNull()
  expect(useFortuneStore.getState().profile).toBeNull()
  expect(useProfileStore.getState()).toMatchObject({ myAge: 28, myGender: 'female' })
})
async function open() {
  const screen = render(<MyScreen />)
  await waitFor(() => expect(screen.getByText('기존이름')).toBeTruthy())
  fireEvent.press(screen.getByText('기존이름'))
  return screen
}
it('shows Save in the pinned footer and persists all edited values only after pressing it', async () => {
  const screen = await open()
  expect(within(screen.getByTestId('sheet-footer')).getByText('저장')).toBeTruthy()
  fireEvent.changeText(screen.getByLabelText('프로필 닉네임'), '새로운이름')
  fireEvent.changeText(screen.getByLabelText('프로필 나이'), '31')
  fireEvent.press(screen.getByText('남성'))
  expect(await identity.getLastNickname()).toBe('기존이름')
  expect(useProfileStore.getState()).toMatchObject({ myAge: 28, myGender: 'female' })
  await act(async () => fireEvent.press(screen.getByLabelText('프로필 저장')))
  expect(screen.queryByTestId('bottom-sheet')).toBeNull()
  expect(await identity.getLastNickname()).toBe('새로운이름')
  expect(useProfileStore.getState()).toMatchObject({ myAge: 31, myGender: 'male' })
  expect(JSON.parse((await AsyncStorage.getItem('sodate-profile'))!).state).toMatchObject({ myAge: 31, myGender: 'male' })
})
it.each(['닫기', '팝업 바깥 영역 닫기'])('discards unsaved nickname, age and gender on %s and restores stored values on reopen', async (close) => {
  const screen = await open()
  fireEvent.changeText(screen.getByLabelText('프로필 닉네임'), '저장안한이름')
  fireEvent.changeText(screen.getByLabelText('프로필 나이'), '40')
  fireEvent.press(screen.getByText('남성'))
  fireEvent.press(screen.getByLabelText(close))
  expect(screen.queryByTestId('bottom-sheet')).toBeNull()
  expect(await identity.getLastNickname()).toBe('기존이름')
  expect(useProfileStore.getState()).toMatchObject({ myAge: 28, myGender: 'female' })
  fireEvent.press(screen.getByText('기존이름'))
  expect(screen.getByLabelText('프로필 닉네임').props.value).toBe('기존이름')
  expect(screen.getByLabelText('프로필 나이').props.value).toBe('28')
})
it('can save cleared optional age and gender', async () => {
  const screen = await open()
  fireEvent.press(screen.getByText('초기화'))
  fireEvent.press(screen.getByText('여성'))
  await act(async () => fireEvent.press(screen.getByLabelText('프로필 저장')))
  expect(useProfileStore.getState()).toMatchObject({ myAge: null, myGender: null })
})
it('blocks invalid nicknames without changing stored profile values', async () => {
  jest.spyOn(AppAlert, 'alert').mockImplementation(() => {})
  const screen = await open()
  fireEvent.changeText(screen.getByLabelText('프로필 닉네임'), '한')
  fireEvent.changeText(screen.getByLabelText('프로필 나이'), '35')
  await act(async () => fireEvent.press(screen.getByLabelText('프로필 저장')))
  expect(screen.getByTestId('sheet-footer')).toBeTruthy()
  expect(await identity.getLastNickname()).toBe('기존이름')
  expect(useProfileStore.getState().myAge).toBe(28)
})
it('prevents duplicate saves and closing until the current save completes', async () => {
  const screen = await open()
  let finish!: () => void
  const save = jest.spyOn(identity, 'setLastNickname').mockImplementation(() => new Promise<void>(resolve => { finish = resolve }))
  fireEvent.press(screen.getByLabelText('프로필 저장'))
  fireEvent.press(screen.getByLabelText('프로필 저장'))
  fireEvent.press(screen.getByLabelText('닫기'))
  expect(save).toHaveBeenCalledTimes(1)
  expect(screen.getByTestId('bottom-sheet')).toBeTruthy()
  await act(async () => finish())
  expect(screen.queryByTestId('bottom-sheet')).toBeNull()
})
