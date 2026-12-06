import { Alert } from 'react-native'
import { useFavoriteStore } from '@/stores/favoriteStore'
import { supabase } from '@/lib/supabase'

jest.mock('@/lib/supabase', () => ({ supabase: { rpc: jest.fn() } }))
jest.mock('expo-application', () => ({ getAndroidId: () => 'test-device' }))

const rpc = jest.mocked(supabase.rpc)
let alert: jest.SpyInstance

function choose(label: string) {
  const buttons = alert.mock.calls[alert.mock.calls.length - 1][2]
  const button = buttons.find((b: { text: string }) => b.text === label)
  expect(button).toBeDefined()
  button.onPress()
}

describe('찜 변경 확인', () => {
  beforeEach(() => {
    rpc.mockReset()
    rpc.mockResolvedValue({ data: null, error: null } as any)
    alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
    useFavoriteStore.setState({ deviceId: 'test-device', favoriteIds: new Set(), loading: false })
  })

  afterEach(() => alert.mockRestore())

  it('추가 확인 전이나 취소한 경우 상태와 서버를 변경하지 않는다', async () => {
    const pending = useFavoriteStore.getState().toggle('event-1')
    expect(alert.mock.calls[0].slice(0, 2)).toEqual(['찜 추가', '이 일정을 찜할까요?'])
    expect(rpc).not.toHaveBeenCalled()
    expect(useFavoriteStore.getState().favoriteIds.size).toBe(0)
    choose('취소')
    await pending
    expect(rpc).not.toHaveBeenCalled()
    expect(useFavoriteStore.getState().favoriteIds.size).toBe(0)
  })

  it('추가를 누른 뒤에만 서버에 추가하고 확인창 닫힘으로 취소되지 않는다', async () => {
    const pending = useFavoriteStore.getState().toggle('event-1')
    choose('추가')
    alert.mock.calls[0][3].onDismiss()
    await pending
    expect(rpc).toHaveBeenCalledWith('set_favorite', {
      p_device_id: 'test-device', p_event_id: 'event-1', p_on: true,
    })
    expect(useFavoriteStore.getState().favoriteIds.has('event-1')).toBe(true)
  })

  it('해제를 확인한 뒤에만 기존 찜을 해제한다', async () => {
    useFavoriteStore.setState({ favoriteIds: new Set(['event-1']) })
    const pending = useFavoriteStore.getState().toggle('event-1')
    expect(alert.mock.calls[0][0]).toBe('찜 해제')
    expect(useFavoriteStore.getState().favoriteIds.has('event-1')).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
    choose('해제')
    await pending
    expect(rpc).toHaveBeenCalledWith('set_favorite', {
      p_device_id: 'test-device', p_event_id: 'event-1', p_on: false,
    })
    expect(useFavoriteStore.getState().favoriteIds.has('event-1')).toBe(false)
  })

  it('확인창을 뒤로 닫아도 기존 찜을 유지한다', async () => {
    useFavoriteStore.setState({ favoriteIds: new Set(['event-1']) })
    const pending = useFavoriteStore.getState().toggle('event-1')
    alert.mock.calls[0][3].onDismiss()
    await pending
    expect(rpc).not.toHaveBeenCalled()
    expect(useFavoriteStore.getState().favoriteIds.has('event-1')).toBe(true)
  })

  it('연속 탭해도 확인창과 저장 요청을 중복하지 않는다', async () => {
    const first = useFavoriteStore.getState().toggle('event-1')
    const second = useFavoriteStore.getState().toggle('event-1')
    expect(alert).toHaveBeenCalledTimes(1)
    choose('추가')
    await Promise.all([first, second])
    expect(rpc).toHaveBeenCalledTimes(1)
  })

  it('저장 실패 시 되돌리고 다시 확인하여 재시도할 수 있다', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'failed' } } as any)
    const failed = useFavoriteStore.getState().toggle('event-1')
    choose('추가')
    await failed
    expect(useFavoriteStore.getState().favoriteIds.has('event-1')).toBe(false)
    const retry = useFavoriteStore.getState().toggle('event-1')
    expect(alert).toHaveBeenCalledTimes(2)
    choose('추가')
    await retry
    expect(useFavoriteStore.getState().favoriteIds.has('event-1')).toBe(true)
  })
})
