import AsyncStorage from '@react-native-async-storage/async-storage'
import { AVATARS } from '../lib/avatars'
import { generateNickname, ensureNickname, getLastNickname, setLastNickname } from '../lib/reviewIdentity'
import { useAvatarStore } from '../stores/avatarStore'
afterEach(() => jest.restoreAllMocks())
it('maps every original image to its distinct pose and keeps generated names within the 20 character limit', () => {
  expect(AVATARS).toHaveLength(30)
  expect(new Set(AVATARS.map(a => a.nicknameBase)).size).toBe(30)
  const random = jest.spyOn(Math, 'random').mockReturnValue(0)
  for (const a of AVATARS) {
    expect(generateNickname(a.id)).toBe(`${a.nicknameBase}10`)
    expect(generateNickname(a.id).length).toBeLessThanOrEqual(20)
    expect((a.source as {uri: string}).uri).toContain(`${a.id.slice(-2)}.png`)
  }
  random.mockReturnValue(0.999999)
  expect(generateNickname('bitti_03')).toBe('생선안은고양이99')
})
it('uses the currently selected profile and keeps random suggestions unsaved until confirmed', async () => {
  await setLastNickname('내가정한이름')
  useAvatarStore.getState().setAvatarId('bitti_26')
  jest.spyOn(Math, 'random').mockReturnValue(0.5)
  expect(generateNickname()).toBe('당근든햄스터55')
  expect(await getLastNickname()).toBe('내가정한이름')
  expect(await ensureNickname()).toBe('내가정한이름')
})
it('assigns and saves a single first nickname to concurrent callers, using the stored avatar after hydration', async () => {
  await AsyncStorage.removeItem('sodate_last_nickname')
  const hydrated = jest.spyOn(useAvatarStore.persist, 'hasHydrated').mockReturnValue(false)
  const hydrate = jest.spyOn(useAvatarStore.persist, 'rehydrate').mockImplementation(async () => {
    useAvatarStore.getState().setAvatarId('bitti_23')
    hydrated.mockReturnValue(true)
  })
  useAvatarStore.getState().setAvatarId('bitti_01')
  jest.spyOn(Math, 'random').mockReturnValue(0)
  const names = await Promise.all([ensureNickname(), ensureNickname(), ensureNickname()])
  expect(names).toEqual(['물에뜬수달10', '물에뜬수달10', '물에뜬수달10'])
  expect(hydrate).toHaveBeenCalledTimes(1)
  expect(await getLastNickname()).toBe('물에뜬수달10')
  useAvatarStore.getState().setAvatarId('bitti_02')
  expect(await ensureNickname()).toBe('물에뜬수달10')
})
