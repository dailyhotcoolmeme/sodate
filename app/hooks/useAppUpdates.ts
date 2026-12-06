import { useEffect, useRef } from 'react'
import { AppState } from 'react-native'
import * as Updates from 'expo-updates'

/** Fetch on launch/resume; apply only when the caller confirms no work can be lost. */
export function useAppUpdates(enabled: boolean, canReload: boolean) {
  const { isUpdatePending } = Updates.useUpdates()
  const checking = useRef(false)
  const reloading = useRef(false)

  useEffect(() => {
    if (!enabled || !Updates.isEnabled) return
    let active = true
    const check = async () => {
      if (checking.current) return
      checking.current = true
      try {
        const update = await Updates.checkForUpdateAsync()
        if (active && update.isAvailable) await Updates.fetchUpdateAsync()
      } catch {
        // Offline or already checking natively: retain the working app and try next resume.
      } finally {
        checking.current = false
      }
    }
    void check()
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check()
    })
    return () => { active = false; subscription.remove() }
  }, [enabled])

  useEffect(() => {
    if (!enabled || !Updates.isEnabled || !isUpdatePending || !canReload || reloading.current) return
    reloading.current = true
    void Updates.reloadAsync().catch(() => { reloading.current = false })
  }, [enabled, canReload, isUpdatePending])
}
