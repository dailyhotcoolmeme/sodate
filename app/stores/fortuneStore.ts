import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { birthSolarDate, type FortuneProfile } from '@/lib/loveFortune'

export const FORTUNE_PROFILE_KEY = 'sodate-love-fortune-v1'
let loading: Promise<void> | null = null
interface FortuneState {
  profile: FortuneProfile | null; loaded: boolean; error: string
  hydrate: () => Promise<void>; save: (profile: FortuneProfile) => Promise<void>; clear: () => Promise<void>
}
/** 출생 정보는 이 저장소에만 저장한다. 서버·통계·공유 데이터와 연결하지 않는다. */
export const useFortuneStore = create<FortuneState>((set, get) => ({
  profile: null, loaded: false, error: '',
  hydrate: async () => {
    if (get().loaded) return
    if (!loading) loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(FORTUNE_PROFILE_KEY)
        let profile: FortuneProfile | null = null
        if (raw) {
          try { profile = JSON.parse(raw); birthSolarDate(profile!) }
          catch { throw new Error('저장된 출생 정보를 불러오지 못했어요. 다시 확인해주세요.') }
        }
        set({ profile, loaded: true, error: '' })
      } catch (e) { set({ error: e instanceof Error ? e.message : '저장 정보를 불러오지 못했어요.' }) }
      finally { loading = null }
    })()
    await loading
  },
  save: async profile => {
    birthSolarDate(profile)
    // 저장이 실패하면 화면상의 완료 상태도 바꾸지 않는다.
    const clean: FortuneProfile = { birthday: profile.birthday, gender: profile.gender, calendar: profile.calendar,
      leapMonth: profile.leapMonth, birthTime: profile.birthTime, region: profile.region }
    await AsyncStorage.setItem(FORTUNE_PROFILE_KEY, JSON.stringify(clean))
    set({ profile: clean, loaded: true, error: '' })
  },
  clear: async () => {
    await AsyncStorage.removeItem(FORTUNE_PROFILE_KEY)
    set({ profile: null, loaded: true, error: '' })
  },
}))
