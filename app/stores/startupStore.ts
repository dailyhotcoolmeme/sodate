import { create } from 'zustand'

/**
 * 시작 화면과 온보딩을 판정하는 동안 소개팅 조회를 잠시 미루는 상태.
 *
 * 예전에는 시작 경로 '/'(소개팅 피드)를 _layout이 '/board'로 바꿨다.
 * 그 사이에 소개팅 피드가 **통째로 마운트되면서 일정 60건을
 * 조회하고 광고까지 미리 불러온 뒤 곧바로 버려졌다** — 쓰지도 않을 화면을 다 그리고
 * 지우느라 시작이 느렸다(2026-09-01 오너 "앱 여는 게 왜 이렇게 느리냐" 제보로 발견).
 *
 * 현재 일반 실행은 소개팅 홈이며, 온보딩이나 알림 진입 판정 전의 불필요한 조회를 막는다.
 * _layout이 판정을 마치면 done()을 불러 조회를 시작한다.
 */
interface StartupState {
  /** true = 시작 화면 판정 중. 무거운 조회를 미룬다. */
  redirecting: boolean
  done: () => void
}

export const useStartupStore = create<StartupState>((set) => ({
  redirecting: true,
  done: () => set({ redirecting: false }),
}))
