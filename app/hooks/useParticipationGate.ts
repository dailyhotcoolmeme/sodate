import { useDailyFortune } from '@/hooks/useDailyFortune'

/** 소개팅 이어보기 조건은 기기별 오늘의 연애운 조회다. 게시글 이력과 관계없다. */
export function useParticipationGate() {
  const fortune = useDailyFortune()
  return { locked: !fortune.viewedToday, loading: !fortune.loaded, error: fortune.error, refresh: fortune.hydrate, card: fortune.card }
}
