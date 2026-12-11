/** 읽기 요청만 일시적인 연결 오류에서 다시 시도한다. 권한·SQL 오류는 재시도하지 않는다. */
const RETRY_DELAYS_MS = [400, 1200]

function isPermanentError(err: unknown): boolean {
  const e = err as { code?: string } | null
  return !!(e && typeof e.code === 'string' && e.code.length > 0)
}

export async function fetchWithRetry<T extends { error: unknown }>(run: () => PromiseLike<T>): Promise<T> {
  let last: T | undefined
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    let res: T
    try {
      res = await run()
    } catch (e) {
      // 요청 자체가 못 나간 경우(네트워크 끊김·타임아웃)도 같은 규칙으로 다룬다.
      if (attempt === RETRY_DELAYS_MS.length) throw e
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]))
      continue
    }
    if (!res.error) return res
    if (isPermanentError(res.error) || attempt === RETRY_DELAYS_MS.length) return res
    last = res
    await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]))
  }
  return last as T
}

