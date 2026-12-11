import { useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import { useFocusEffect } from 'expo-router'
import { useCallback } from 'react'
import { useFortuneStore } from '@/stores/fortuneStore'
import { calculateLoveFortune, fortuneDay } from '@/lib/loveFortune'

export function useDailyFortune() {
  const state = useFortuneStore(), [day, setDay] = useState(fortuneDay)
  const today = fortuneDay()
  useEffect(() => { void state.hydrate() }, [state.hydrate])
  const refresh = useCallback(() => { setDay(fortuneDay()) }, [])
  useFocusEffect(refresh)
  useEffect(() => {
    const listener = AppState.addEventListener('change', value => { if (value === 'active') refresh() })
    const tick = setInterval(refresh, 30000)
    const midnight = Date.parse(`${fortuneDay()}T00:00:00+09:00`) + 86400000
    const rollover = setTimeout(refresh, Math.max(1, midnight - Date.now() + 1))
    return () => { listener.remove(); clearInterval(tick); clearTimeout(rollover) }
  }, [refresh, day])
  const result = useMemo(() => {
    if (!state.loaded || !state.profile || state.viewedDay !== today) return { card: null, calculationError: '' }
    try { return { card: calculateLoveFortune(state.profile, today), calculationError: '' } }
    catch { return { card: null, calculationError: '출생 정보를 다시 확인해주세요.' } }
  }, [state.loaded, state.profile, state.viewedDay, day, today])
  return { ...state, ...result, viewedToday: !!result.card && state.viewedDay === today }
}
