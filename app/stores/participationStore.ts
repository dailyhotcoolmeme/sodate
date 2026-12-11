import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { fortuneDay } from '@/lib/loveFortune'

export const POST_PARTICIPATION_KEY = 'sodate-post-participation-v1'
let loading: Promise<void> | null = null
interface ParticipationState {
  postedDay: string | null
  loaded: boolean
  hydrate: () => Promise<void>
  recordPost: (postId: string) => Promise<void>
}

/** 글 본문·출생 정보와 분리하여, 실제 글 등록이 완료된 날짜만 기기에 기억한다. */
export const useParticipationStore = create<ParticipationState>((set, get) => ({
  postedDay: null, loaded: false,
  hydrate: async () => {
    if (get().loaded) return
    if (!loading) loading = (async () => {
      let postedDay: string | null = null
      try {
        const raw = await AsyncStorage.getItem(POST_PARTICIPATION_KEY)
        const value = raw ? JSON.parse(raw) : null
        if (value?.version === 1 && typeof value.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.day) && typeof value.postId === 'string' && value.postId.trim()) postedDay = value.day
      } catch { /* 읽기 실패는 등록 완료로 취급하지 않는다. */ }
      // 읽기를 기다리는 동안 새 글을 등록했으면 그 완료 상태를 우선한다.
      if (!get().loaded) set({ postedDay, loaded: true })
    })().finally(() => { loading = null })
    await loading
  },
  recordPost: async postId => {
    if (!postId.trim()) return
    const day = fortuneDay()
    set({ postedDay: day, loaded: true })
    try {
      await AsyncStorage.setItem(POST_PARTICIPATION_KEY, JSON.stringify({ version: 1, day, postId }))
    } catch { /* 이미 게시된 글을 저장 실패 때문에 재전송하게 하지 않는다. 이번 실행의 해제는 유지한다. */ }
  },
}))
