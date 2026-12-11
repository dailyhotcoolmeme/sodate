import { create } from 'zustand'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { birthSolarDate, calculateLoveFortune, fortuneDay, type FortuneCardData, type FortuneProfile } from '@/lib/loveFortune'
import { recordFortuneRead, FORTUNE_PROFILE_CONSENT_VERSION, type FortuneProfileConsent } from '@/lib/fortuneHistory'

export const FORTUNE_PROFILE_KEY = 'sodate-love-fortune-v1'
let loading: Promise<void> | null = null
interface FortuneState {
  profile: FortuneProfile | null; viewedDay: string | null; loaded: boolean; error: string
  profileRecording: boolean; profileConsentAt: string | null
  hydrate: () => Promise<void>; save: (profile: FortuneProfile) => Promise<void>; clear: () => Promise<void>
  view: (profile: FortuneProfile, profileRecording?: boolean) => Promise<FortuneCardData>
}
/** 기존 출생정보를 자동으로 서버 전송하지 않는다. 새 기록 동의를 별도로 저장한다. */
export const useFortuneStore = create<FortuneState>((set, get) => ({
  profile: null, viewedDay: null, loaded: false, error: '', profileRecording: false, profileConsentAt: null,
  hydrate: async () => {
    if (get().loaded) return
    if (!loading) loading = (async () => {
      try {
        const raw = await AsyncStorage.getItem(FORTUNE_PROFILE_KEY)
        let profile: FortuneProfile | null = null, viewedDay: string | null = null
        let profileRecording = false, profileConsentAt: string | null = null
        if (raw) {
          try {
            const value = JSON.parse(raw)
            // 이전 저장값은 입력 정보만 복원한다. 자동 계산/과거 글 등록을 조회 완료로 간주하지 않는다.
            profile = value?.version === 2 ? value.profile : value
            birthSolarDate(profile!)
            if (value?.version === 2 && typeof value.viewedDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.viewedDay)) viewedDay = value.viewedDay
            if (value?.profileConsent?.version === FORTUNE_PROFILE_CONSENT_VERSION && Number.isFinite(Date.parse(value.profileConsent.at))) {
              profileRecording = true; profileConsentAt = value.profileConsent.at
            }
          }
          catch { throw new Error('저장된 출생 정보를 불러오지 못했어요. 다시 확인해주세요.') }
        }
        set({ profile, viewedDay, loaded: true, error: '', profileRecording, profileConsentAt })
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
    await AsyncStorage.setItem(FORTUNE_PROFILE_KEY, JSON.stringify({ version: 2, profile: clean, viewedDay: null }))
    set({ profile: clean, viewedDay: null, loaded: true, error: '', profileRecording: false, profileConsentAt: null })
  },
  view: async (profile, profileRecording = false) => {
    const card = calculateLoveFortune(profile, fortuneDay())
    const clean: FortuneProfile = { birthday: profile.birthday, gender: profile.gender, calendar: profile.calendar,
      leapMonth: profile.leapMonth, birthTime: profile.birthTime, region: profile.region }
    // 조회 계산과 완료 이력을 하나의 저장으로 확정한다. 실패·작성·단순 팝업 열기는 잠금을 해제하지 않는다.
    const consent: FortuneProfileConsent | undefined = profileRecording ? { version: FORTUNE_PROFILE_CONSENT_VERSION,
      at: get().profileRecording && get().profileConsentAt ? get().profileConsentAt! : new Date().toISOString() } : undefined
    await AsyncStorage.setItem(FORTUNE_PROFILE_KEY, JSON.stringify({ version: 2, profile: clean, viewedDay: card.date, profileConsent: consent }))
    // 계산·기기 저장이 끝난 실제 조회만 기록한다. 통신 실패는 조회 성공을 취소하지 않는다.
    if (consent) await recordFortuneRead(card, clean, consent).catch(() => {})
    else await recordFortuneRead(card).catch(() => {})
    set({ profile: clean, viewedDay: card.date, loaded: true, error: '', profileRecording: !!consent, profileConsentAt: consent?.at ?? null })
    return card
  },
  clear: async () => {
    await AsyncStorage.removeItem(FORTUNE_PROFILE_KEY)
    set({ profile: null, viewedDay: null, loaded: true, error: '', profileRecording: false, profileConsentAt: null })
  },
}))
