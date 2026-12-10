import { AppAlert as Alert } from '@/lib/appAlert'


/**
 * 내 위치 얻기(내 주변 정렬용). expo-location 은 네이티브 모듈이라 재빌드 전 바이너리엔
 * 없을 수 있다 — 실패하면 조용히 null 반환(호출부가 안내). 권한 거부도 null.
 */
export async function getMyLocation(): Promise<{ lat: number; lng: number } | null> {
  try {
    const Location = await import('expo-location')
    const { status } = await Location.requestForegroundPermissionsAsync()
    if (status !== 'granted') {
      Alert.alert('위치 권한 필요', '내 주변 혼술바를 보려면 위치 권한을 허용해주세요.')
      return null
    }
    // GPS 신호가 안 잡히면(실내 등) getCurrentPositionAsync 가 끝없이 대기한다 — "위치
    // 확인중"이 영영 안 풀리던 버그(2026-08-24 오너 제보). 10초 넘으면 포기하고 null.
    const pos = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: 3 }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10000)),
    ])
    if (!pos) {
      Alert.alert('위치를 찾을 수 없어요', '잠시 후 다시 시도해주세요.')
      return null
    }
    return { lat: pos.coords.latitude, lng: pos.coords.longitude }
  } catch {
    return null
  }
}

/**
 * 이미 위치 권한이 허용돼 있는지. 사전 안내(프리퍼미션) 팝업을 띄울지 판단하는 용도 —
 * 이미 허용한 사람에게 또 물으면 잔소리가 된다. request 가 아니라 get 이라 이 함수
 * 자체로는 OS 권한 팝업이 뜨지 않는다.
 */
export async function isLocationGranted(): Promise<boolean> {
  try {
    const Location = await import('expo-location')
    const { status } = await Location.getForegroundPermissionsAsync()
    return status === 'granted'
  } catch {
    return false
  }
}

/** 두 좌표 간 거리(km, 하버사인). */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371
  const dLat = ((bLat - aLat) * Math.PI) / 180
  const dLng = ((bLng - aLng) * Math.PI) / 180
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(s))
}

/** 리스트 슬롯에 보여줄 거리 표시(2026-08-25) — 1km 미만은 m, 이상은 소수점 1자리 km. */
export function formatDistanceKm(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)}m`
  return `${km.toFixed(1)}km`
}
