import { create } from 'zustand'
import type { AlertButton, AlertOptions } from 'react-native'

export type AppAlertButton = AlertButton & { variant?: 'link' }
export type AppAlertRequest = {
  id: number; host: string; title: string; message?: string
  buttons: AppAlertButton[]; options?: AlertOptions
}
let nextId = 0
const hosts: string[] = []
export const useAppAlertStore = create<{
  current: AppAlertRequest | null; queue: AppAlertRequest[]; dismissId: number; rootBlockers: number
}>(() => ({ current: null, queue: [], dismissId: 0, rootBlockers: 0 }))

export function registerAlertHost(host: string) {
  hosts.push(host)
  return () => {
    const index = hosts.indexOf(host)
    if (index >= 0) hosts.splice(index, 1)
    const state = useAppAlertStore.getState()
    const queue = state.queue.filter(r => r.host !== host)
    if (state.current?.host === host) useAppAlertStore.setState({ current: queue[0] ?? null, queue: queue.slice(1) })
    else useAppAlertStore.setState({ queue })
  }
}
export function finishAppAlert(id: number) {
  const state = useAppAlertStore.getState()
  if (state.current?.id !== id) return
  useAppAlertStore.setState({ current: state.queue[0] ?? null, queue: state.queue.slice(1) })
}
export function dismissAppAlert(host: string): boolean {
  const state = useAppAlertStore.getState()
  if (state.current?.host !== host) return false
  useAppAlertStore.setState({ dismissId: state.dismissId + 1 })
  return true
}
export const AppAlert = {
  alert(title: string, message?: string, buttons?: AppAlertButton[], options?: AlertOptions) {
    const request: AppAlertRequest = { id: ++nextId, host: hosts.at(-1) ?? 'root', title, message,
      buttons: buttons?.length ? buttons : [{ text: '확인' }], options }
    const state = useAppAlertStore.getState()
    if (state.current) useAppAlertStore.setState({ queue: [...state.queue, request] })
    else useAppAlertStore.setState({ current: request })
  },
}

/** iOS에서는 처리 스피너의 네이티브 모달이 닫힌 뒤 안내 시트를 연다. */
export function blockRootAlerts(): () => void {
  useAppAlertStore.setState(s => ({ rootBlockers: s.rootBlockers + 1 }))
  let released = false
  return () => {
    if (released) return
    released = true
    useAppAlertStore.setState(s => ({ rootBlockers: Math.max(0, s.rootBlockers - 1) }))
  }
}
