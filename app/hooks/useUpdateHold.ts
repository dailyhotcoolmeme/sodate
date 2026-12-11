import { useLayoutEffect, useRef } from 'react'
import { setUpdateHold } from '@/lib/appUpdates'

/** 미저장 입력·열린 시트·최초 조회를 OTA 재시작으로부터 보호한다. */
export function useUpdateHold(held: boolean) {
  const owner = useRef(Symbol('update-hold')).current
  useLayoutEffect(() => {
    setUpdateHold(held, owner)
    return () => setUpdateHold(false, owner)
  }, [held, owner])
}
