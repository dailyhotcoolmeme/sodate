import AsyncStorage from '@react-native-async-storage/async-storage'
import { AVATARS, getAvatar, isCurrentAvatarId, randomAvatarId } from '../lib/avatars'
import { useAvatarStore } from '../stores/avatarStore'

afterEach(() => jest.restoreAllMocks())

it('offers all 30 distinct approved characters, including the last six', () => {
  expect(AVATARS).toHaveLength(30)
  expect(new Set(AVATARS.map(a => a.id)).size).toBe(30)
  AVATARS.forEach((avatar, index) => {
    expect(getAvatar(avatar.id)).toBe(avatar)
    expect((avatar.source as { uri: string }).uri).toContain(`/${String(index + 1).padStart(2, '0')}.png`)
  })
})

it('replaces legacy and missing avatars consistently across posts and replies without changing each render', () => {
  const assigned = new Set<string>()
  for (let author = 0; author < 3000; author++) {
    const seed = `existing-author-${author}`
    const post = getAvatar('thumbs_24', seed)
    expect(getAvatar(null, seed)).toBe(post)
    expect(getAvatar('thumbs_01', seed)).toBe(post)
    assigned.add(post.id)
  }
  expect(assigned.size).toBe(30)
})

it('can randomly assign every one of the 30 characters', () => {
  const random = jest.spyOn(Math, 'random')
  AVATARS.forEach((avatar, index) => {
    random.mockReturnValue((index + 0.5) / 30)
    expect(randomAvatarId()).toBe(avatar.id)
  })
})

it('migrates a saved thumbs profile once and retains the replacement after rehydration', async () => {
  await AsyncStorage.setItem('sodate-avatar', JSON.stringify({ state: { avatarId: 'thumbs_07' }, version: 0 }))
  jest.spyOn(Math, 'random').mockReturnValue(29.5 / 30)
  await useAvatarStore.persist.rehydrate()
  expect(useAvatarStore.getState().avatarId).toBe('bitti_30')
  jest.spyOn(Math, 'random').mockReturnValue(0)
  await useAvatarStore.persist.rehydrate()
  expect(useAvatarStore.getState().avatarId).toBe('bitti_30')
})

it('retains a manually selected new profile and replaces invalid saved values', async () => {
  useAvatarStore.getState().setAvatarId('bitti_26')
  await useAvatarStore.persist.rehydrate()
  expect(useAvatarStore.getState().avatarId).toBe('bitti_26')
  await AsyncStorage.setItem('sodate-avatar', JSON.stringify({ state: { avatarId: 'unknown' }, version: 1 }))
  await useAvatarStore.persist.rehydrate()
  expect(isCurrentAvatarId(useAvatarStore.getState().avatarId)).toBe(true)
})

it('persists the initial random assignment even when the installation has no saved profile', async () => {
  await AsyncStorage.removeItem('sodate-avatar')
  await useAvatarStore.persist.rehydrate()
  const assigned = useAvatarStore.getState().avatarId
  const saved = JSON.parse((await AsyncStorage.getItem('sodate-avatar'))!)
  expect(saved.state.avatarId).toBe(assigned)
  expect(isCurrentAvatarId(assigned)).toBe(true)
  await useAvatarStore.persist.rehydrate()
  expect(useAvatarStore.getState().avatarId).toBe(assigned)
})
