/**
 * 앱 행동 분석 — 비동기 배치 전송
 * - 앱 성능에 영향 없도록 fire-and-forget
 * - 실패 시 조용히 무시
 * - device_id: AsyncStorage 영구 저장
 * - session_id: 앱 실행당 1회 생성 (메모리)
 */
import AsyncStorage from '@react-native-async-storage/async-storage'
import Constants from 'expo-constants'
import { AppState, Platform } from 'react-native'
import { supabase } from './supabase'

const SESSION_ID = generateId()
let pendingId: Promise<string> | undefined
const APP_VERSION = Constants.expoConfig?.version ?? 'unknown'
export type AnalyticsMenu = 'dating' | 'socialing' | 'honsul' | 'board'

// 배치 큐
const queue: AnalyticsPayload[] = []
let flushTimer: ReturnType<typeof setTimeout> | null = null

export type AnalyticsEventType =
  | 'menu_view'
  | 'item_view'
  | 'outlink_click'
  | 'app_open'
  | 'screen_view'
  | 'event_impression'
  | 'event_view'
  | 'event_apply_click'
  | 'event_favorite_add'
  | 'event_favorite_remove'
  | 'alert_subscribe'
  | 'alert_unsubscribe'
  | 'filter_apply'
  | 'filter_reset'
  | 'sort_change'
  | 'company_view'
  | 'review_view'
  | 'review_click'
  | 'participant_stats_view'
  // 광고 결과 계측 — 예전엔 로드 실패를 catch{} 로 삼켜서, 광고가 안 나와도
  // 안 나온다는 사실조차 알 수 없었다(2026-07-28 iOS에서 실제로 겪음).
  // 출시 후 플랫폼별 충전율·오류를 DB에서 바로 볼 수 있게 남긴다.
  | 'ad_load_success'
  | 'ad_load_fail'
  | 'ad_layout'
  | 'ad_impression'
  // 자체 홍보 배너(AdMob 아님) 탭 — 커뮤니티 피드 맨 위(2026-08-19).
  // ⚠️ 2026-09-02 배너가 admin 관리형(banners 테이블)으로 바뀌면서 아래 두 종류로 대체됐다.
  //    이 값은 그 전 기록을 읽을 때 필요해서 남겨둔다(새로 쓰지 않는다).
  | 'promo_banner_tap'
  // 메뉴 상단 배너(2026-09-02) — 노출은 "실제로 화면에 보인 장"만 센다.
  // 그래야 "몇 번 보이고 몇 번 눌렸나"가 나온다. properties: { banner_id, menu }
  | 'banner_impression'
  | 'banner_click'

interface AnalyticsPayload {
  event_type: AnalyticsEventType
  event_id?: string
  company_id?: string
  device_id: string
  session_id: string
  menu?: AnalyticsMenu
  app_version: string
  platform: string
  properties?: Record<string, any>
}

function generateId(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
  })
}

// 첫 실행 시 여러 기록이 동시에 발생해도 같은 기기 ID를 사용한다.
function getDeviceId(): Promise<string> {
  return pendingId ??= loadDeviceId()
}

async function loadDeviceId(): Promise<string> {
  try {
    let id = await AsyncStorage.getItem('@sodate_device_id')
    if (!id) {
      id = generateId()
      await AsyncStorage.setItem('@sodate_device_id', id)
    }
    return id
  } catch {
    pendingId = undefined
    return 'unknown'
  }
}

async function flush() {
  if (queue.length === 0) return
  const batch = queue.splice(0, queue.length)
  try {
    await (supabase as any).from('analytics_events').insert(batch)
  } catch {
    // 분석 실패는 조용히 무시
  }
}

function scheduleFlush() {
  if (flushTimer) return
  flushTimer = setTimeout(() => {
    flushTimer = null
    flush()
  }, 3000) // 3초 대기 후 배치 전송
}

// 신청 링크로 외부 앱이 열리면 지연 전송 타이머가 멈출 수 있다.
AppState.addEventListener('change', state => {
  if (state === 'background') void flush()
})

export async function track(
  eventType: AnalyticsEventType,
  options?: {
    menu?: AnalyticsMenu
    eventId?: string
    companyId?: string
    properties?: Record<string, any>
  }
) {
  try {
    const deviceId = await getDeviceId()
    const row: AnalyticsPayload = {
      event_type: eventType,
      event_id: options?.eventId,
      company_id: options?.companyId,
      device_id: deviceId,
      session_id: SESSION_ID,
      platform: Platform.OS,
      menu: options?.menu,
      app_version: APP_VERSION,
      properties: options?.properties ?? {},
    }
    queue.push(row)
    // 전체 분석과 메뉴별 상세에 같은 동작을 한 번씩 기록한다.
    if (row.menu === 'dating' || row.menu === 'socialing') {
      if (eventType === 'event_view') queue.push({ ...row, event_type: 'item_view' })
      if (eventType === 'event_apply_click') queue.push({ ...row, event_type: 'outlink_click' })
    }
    // 외부 이동 시에는 10건이 안 되어도 즉시 전송
    if (queue.length >= 10 || eventType === 'event_apply_click' || eventType === 'outlink_click') {
      flush()
    } else {
      scheduleFlush()
    }
  } catch {
    // 추적 실패는 조용히 무시
  }
}
