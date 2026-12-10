import { create } from 'zustand'
import { persist, createJSONStorage } from 'zustand/middleware'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { isCurrentAvatarId, randomAvatarId } from '@/lib/avatars'

/** 30종 중 한 번 무작위 배정하고, 직접 고른 값은 재실행 후에도 유지한다. */
interface AvatarState {
  avatarId: string | null
  setAvatarId: (id: string | null) => void
}

export const useAvatarStore = create<AvatarState>()(
  persist(
    (set) => ({
      avatarId: randomAvatarId(),
      setAvatarId: (avatarId) => set({ avatarId }),
    }),
    {
      name: 'sodate-avatar',
      storage: createJSONStorage(() => AsyncStorage),
      version: 1,
      onRehydrateStorage: () => (state) => {
        // 처음 설치해 저장값이 없어도 최초 배정값을 기록해 재실행 때 바뀌지 않게 한다.
        if (state) state.setAvatarId(state.avatarId)
      },
      migrate: (persisted) => {
        const state = persisted as { avatarId?: unknown } | undefined
        return { avatarId: isCurrentAvatarId(state?.avatarId) ? state.avatarId : randomAvatarId() }
      },
      merge: (persisted, current) => {
        const state = persisted as { avatarId?: unknown } | undefined
        return { ...current, avatarId: isCurrentAvatarId(state?.avatarId) ? state.avatarId : current.avatarId }
      },
    },
  ),
)
