import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { getParticipationStatus, submitParticipationVote, isParticipationUnlocked, nextKoreaDay, type ParticipationStatus } from '@/lib/participation'
import { track } from '@/lib/analytics'

export function useParticipationGate() {
  const [status, setStatus] = useState<ParticipationStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [postPending, setPostPending] = useState(false)
  const mounted = useRef(true), sequence = useRef(0)
  const voting = useRef(false)
  const apply = (next: ParticipationStatus) => { setStatus(next); setError(''); setPostPending(false); return next }
  const refresh = useCallback(async () => {
    if (voting.current) return null
    const request = ++sequence.current
    setLoading(true); setError('')
    try {
      const next = await getParticipationStatus()
      if (mounted.current && request === sequence.current) return apply(next)
    } catch (e) {
      if (mounted.current && request === sequence.current) setError(e instanceof Error ? e.message : '참여 상태를 확인하지 못했어요.')
    } finally { if (mounted.current && request === sequence.current) setLoading(false) }
    return null
  }, [])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; sequence.current++ } }, [])
  useFocusEffect(useCallback(() => { void refresh() }, [refresh]))
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const schedule = () => { timer = setTimeout(() => { void refresh(); schedule() }, Math.max(1, nextKoreaDay() - Date.now() + 50)) }
    schedule()
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh() })
    return () => { clearTimeout(timer); listener.remove() }
  }, [refresh])
  const vote = useCallback(async (optionId: string) => {
    if (!status || status.requiresFirstPost || voting.current) return false
    voting.current = true
    const request = ++sequence.current
    setLoading(true); setError('')
    try {
      const next = await submitParticipationVote(status.day, optionId)
      if (!mounted.current || request !== sequence.current) return false
      apply(next)
      if (isParticipationUnlocked(next)) { track('participation_complete', { properties: { kind: 'vote' } }); return true }
      setError('날짜가 바뀌었어요. 다시 참여해주세요.')
    } catch (e) {
      if (mounted.current && request === sequence.current) setError(e instanceof Error ? e.message : '투표를 저장하지 못했어요.')
      track('participation_error', { properties: { kind: 'vote' } })
    } finally { voting.current = false; if (mounted.current && request === sequence.current) setLoading(false) }
    return false
  }, [status])
  const posted = useCallback(async () => {
    setPostPending(true)
    const next = await refresh()
    if (next && isParticipationUnlocked(next)) track('participation_complete', { properties: { kind: 'post' } })
    else if (next) setError('등록된 참여를 확인하지 못했어요. 다시 확인해주세요.')
    return !!next && isParticipationUnlocked(next)
  }, [refresh])
  return { status, locked: !isParticipationUnlocked(status), loading, error, postPending, refresh, vote, posted }
}
