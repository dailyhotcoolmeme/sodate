import { AppState } from 'react-native'
import * as Updates from 'expo-updates'

type HoldOwner = string | symbol
const holders = new Set<HoldOwner>()
let pendingReload = false
type UpdateResult = 'latest' | 'applying' | 'error'
let inFlight: Promise<UpdateResult> | null = null
let reloading = false

function applyPending() {
  // 새 팝업의 등록과 이전 팝업 해제가 같은 렌더에서 교차해도 중간에 재시작하지 않는다.
  Promise.resolve().then(async () => {
    if (holders.size || !pendingReload || reloading) return
    pendingReload = false
    reloading = true
    try { await Updates.reloadAsync() } catch { pendingReload = true } finally { reloading = false }
  })
}

/** 작성창·각 팝업이 자기 소유의 보류 상태만 해제한다. */
export function setUpdateHold(held: boolean, owner: HoldOwner = 'legacy-editor'): void {
  if (held) holders.add(owner)
  else holders.delete(owner)
  if (!holders.size) applyPending()
}

export async function checkAndApplyUpdate(): Promise<UpdateResult> {
  if (__DEV__ || !Updates.isEnabled) return 'latest'
  if (reloading || pendingReload) { applyPending(); return 'applying' }
  if (inFlight) return inFlight
  inFlight = (async (): Promise<UpdateResult> => {
    try {
      const check = await Updates.checkForUpdateAsync()
      if (!check.isAvailable) return 'latest'
      await Updates.fetchUpdateAsync()
      pendingReload = true
      applyPending()
      return 'applying'
    } catch { return 'error' }
  })()
  try { return await inFlight } finally { inFlight = null }
}

const PERIODIC_CHECK_MS = 15 * 60 * 1000
export function initAppUpdateChecker(): () => void {
  void checkAndApplyUpdate()
  const sub = AppState.addEventListener('change', state => { if (state === 'active') void checkAndApplyUpdate() })
  const timer = setInterval(() => { if (AppState.currentState === 'active') void checkAndApplyUpdate() }, PERIODIC_CHECK_MS)
  return () => { sub.remove(); clearInterval(timer) }
}
