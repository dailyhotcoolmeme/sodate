import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { getParticipationStatus, isParticipationUnlocked, type ParticipationStatus } from '@/lib/participation'

export function useParticipationGate() {
  const [status, setStatus] = useState<ParticipationStatus | null>(null)
  const [loading, setLoading] = useState(true), [error, setError] = useState('')
  const mounted = useRef(true), sequence = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++sequence.current
    setLoading(true); setError('')
    try {
      const next = await getParticipationStatus()
      if (mounted.current && request === sequence.current) { setStatus(next); return next }
    } catch (e) {
      if (mounted.current && request === sequence.current) setError(e instanceof Error ? e.message : '등록 이력을 확인하지 못했어요.')
    } finally { if (mounted.current && request === sequence.current) setLoading(false) }
    return null
  }, [])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; sequence.current++ } }, [])
  useFocusEffect(useCallback(() => { void refresh() }, [refresh]))
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh() })
    return () => listener.remove()
  }, [refresh])
  return { status, locked: !isParticipationUnlocked(status), loading, error, refresh }
}
