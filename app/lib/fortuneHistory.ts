import AsyncStorage from '@react-native-async-storage/async-storage'
import { AppState } from 'react-native'
import { getAnalyticsContext } from './analytics'
import { supabase } from './supabase'
import { BIRTH_REGIONS, birthSolarDate, type FortuneCardData, type FortuneProfile } from './loveFortune'

export const FORTUNE_OUTBOX_KEY = 'sodate-fortune-history-outbox-v1'
export const FORTUNE_PROFILE_CONSENT_VERSION = 'fortune-profile-2026-12-11-v1'
export type FortuneProfileConsent = { version: typeof FORTUNE_PROFILE_CONSENT_VERSION; at: string }
export function fortuneProfileDetails(profile: FortuneProfile, day: string) {
  const solar = birthSolarDate(profile, day)
  const age = Number(day.slice(0, 4)) - Number(solar.slice(0, 4)) - (day.slice(5) < solar.slice(5) ? 1 : 0)
  return { birthday: profile.birthday, birthday_calendar: profile.calendar, birthday_leap_month: profile.leapMonth,
    age, gender: profile.gender, birth_region: BIRTH_REGIONS.find(r => r.id === profile.region)?.label ?? null }
}
type ReadRecord = {
  id: string; event_type: 'fortune_view'; device_id: string; session_id: string; platform: string
  created_at: string
  properties: { date: string; score: number; title: string; description: string; action: string; tags: string[]; calculation_version: number }
    & Partial<ReturnType<typeof fortuneProfileDetails>> & { profile_consent_version?: string; profile_consent_at?: string }
}
let mutations: Promise<unknown> = Promise.resolve()
let sending: Promise<void> | null = null
function serial<T>(work: () => Promise<T>): Promise<T> {
  const result = mutations.then(work)
  mutations = result.catch(() => {})
  return result
}
const uuid = () => 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
  const r = Math.floor(Math.random() * 16)
  return (c === 'x' ? r : ((r & 3) | 8)).toString(16)
})
async function readQueue(): Promise<ReadRecord[]> {
  const raw = await AsyncStorage.getItem(FORTUNE_OUTBOX_KEY)
  if (!raw) return []
  const rows = JSON.parse(raw)
  if (!Array.isArray(rows)) throw new Error('잘못된 연애운 전송 기록')
  return rows
}

/** 새 안내에 동의한 경우에만 요청받은 네 가지 입력 정보를 추가한다. 출생 시각·사주 원국은 제외한다. */
export async function recordFortuneRead(card: FortuneCardData, profile?: FortuneProfile, consent?: FortuneProfileConsent): Promise<void> {
  const identity = await getAnalyticsContext()
  const record: ReadRecord = {
    id: uuid(), event_type: 'fortune_view', ...identity, created_at: new Date().toISOString(),
    properties: { date: card.date, score: card.score, title: card.title, description: card.description,
      action: card.action, tags: [...card.tags], calculation_version: card.version,
      ...(profile && consent?.version === FORTUNE_PROFILE_CONSENT_VERSION && Number.isFinite(Date.parse(consent.at))
        ? { ...fortuneProfileDetails(profile, card.date), profile_consent_version: consent.version, profile_consent_at: consent.at } : {}) },
  }
  await serial(async () => {
    const rows = await readQueue()
    await AsyncStorage.setItem(FORTUNE_OUTBOX_KEY, JSON.stringify([...rows, record]))
  })
  void flushFortuneReads()
}

/** 서버 응답을 받기 전에는 삭제하지 않는다. 같은 UUID 재전송은 한 건으로 남는다. */
export function flushFortuneReads(): Promise<void> {
  if (sending) return sending
  sending = (async () => {
    while (true) {
      const next = await serial(async () => (await readQueue())[0])
      if (!next) return
      const { error } = await (supabase as any).from('analytics_events').insert(next)
      if (error && error.code !== '23505') return
      await serial(async () => {
        const rows = (await readQueue()).filter(row => row.id !== next.id)
        if (rows.length) await AsyncStorage.setItem(FORTUNE_OUTBOX_KEY, JSON.stringify(rows))
        else await AsyncStorage.removeItem(FORTUNE_OUTBOX_KEY)
      })
    }
  })().catch(() => { /* 오프라인·저장소 오류가 연애운 조회를 막지 않게 다음에 재시도한다. */ })
    .finally(() => { sending = null })
  return sending
}

export function initFortuneReadSync() {
  void flushFortuneReads()
  const listener = AppState.addEventListener('change', state => { if (state === 'active') void flushFortuneReads() })
  const timer = setInterval(() => { if (AppState.currentState === 'active') void flushFortuneReads() }, 60000)
  return () => { listener.remove(); clearInterval(timer) }
}
