import { supabase } from './supabase'
import { getOrCreateToken } from './reviewIdentity'

export const FREE_EVENT_COUNT = 4
export interface ParticipationStatus { requiresFirstPost: boolean; unlocked: boolean }
export function koreaDay(now = Date.now()): string {
  return new Date(now + 9 * 3600000).toISOString().slice(0, 10)
}
export const isParticipationUnlocked = (status: ParticipationStatus | null) => !!status?.unlocked

export async function getParticipationStatus(): Promise<ParticipationStatus> {
  const ownerToken = await getOrCreateToken()
  const { data, error } = await supabase.functions.invoke('board', { body: { action: 'getParticipationStatus', ownerToken } })
  if (error) {
    let message = '등록 이력을 확인하지 못했어요. 다시 시도해주세요.'
    try { message = (await (error as any).context?.json())?.error || message } catch {}
    throw new Error(message)
  }
  if (data?.error) throw new Error(data.error)
  const value = data?.status
  if (!value || typeof value.unlocked !== 'boolean' || typeof value.requiresFirstPost !== 'boolean' ||
    value.requiresFirstPost === value.unlocked) throw new Error('등록 이력을 확인하지 못했어요. 다시 시도해주세요.')
  return { unlocked: value.unlocked, requiresFirstPost: value.requiresFirstPost }
}
