import { supabase } from './supabase'
import { getOrCreateToken } from './reviewIdentity'

export const FREE_EVENT_COUNT = 4
export interface ParticipationStatus {
  day: string
  requiresFirstPost: boolean
  unlocked: boolean
  voteOptionId?: string | null
  question: { id: string; question: string; options: { id: string; label: string }[] }
}
export function koreaDay(now = Date.now()): string {
  return new Date(now + 9 * 3600000).toISOString().slice(0, 10)
}
export function nextKoreaDay(now = Date.now()): number {
  return Date.parse(`${koreaDay(now)}T00:00:00+09:00`) + 86400000
}
export const isParticipationUnlocked = (status: ParticipationStatus | null, now = Date.now()) =>
  !!status?.unlocked && status.day === koreaDay(now)

async function call(body: Record<string, unknown>): Promise<ParticipationStatus> {
  const ownerToken = await getOrCreateToken()
  const { data, error } = await supabase.functions.invoke('board', { body: { ...body, ownerToken } })
  if (error) {
    let message = '참여 상태를 확인하지 못했어요. 다시 시도해주세요.'
    try { message = (await (error as any).context?.json())?.error || message } catch {}
    throw new Error(message)
  }
  if (data?.error) throw new Error(data.error)
  const value = data?.status
  if (!value || typeof value.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.day) ||
    typeof value.unlocked !== 'boolean' || typeof value.requiresFirstPost !== 'boolean' ||
    (value.requiresFirstPost && value.unlocked) ||
    !value.question?.id || typeof value.question.question !== 'string' || !Array.isArray(value.question.options) ||
    !value.question.options.every((o: any) => typeof o.id === 'string' && typeof o.label === 'string')) {
    throw new Error('참여 상태를 확인하지 못했어요. 다시 시도해주세요.')
  }
  return value
}
export const getParticipationStatus = () => call({ action: 'getParticipationStatus' })
export const submitParticipationVote = (day: string, optionId: string) => call({ action: 'participateVote', day, optionId })
