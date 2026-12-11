import { useDailyFortune } from '@/hooks/useDailyFortune'
import { useEffect } from 'react'
import { useParticipationStore } from '@/stores/participationStore'
import { fortuneDay } from '@/lib/loveFortune'

/** 오늘 연애운 조회 또는 실제 커뮤니티 글 등록 중 하나면 소개팅을 이어 본다. */
export function useParticipationGate() {
  const fortune = useDailyFortune()
  const posts = useParticipationStore()
  useEffect(() => { void posts.hydrate() }, [posts.hydrate])
  return { locked: !fortune.viewedToday && posts.postedDay !== fortuneDay(), loading: !fortune.loaded || !posts.loaded,
    error: fortune.error, refresh: async () => { await Promise.all([fortune.hydrate(), posts.hydrate()]) }, card: fortune.card }
}
