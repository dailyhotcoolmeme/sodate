import React, { useEffect, useRef, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useColors } from '@/hooks/useColors'
import type { ParticipationStatus } from '@/lib/participation'
import BoardComposer from './BoardComposer'
import type { ComposerActivity } from './BoardComposer'
import AppSpinner from './AppSpinner'
import LoadingOverlay from './LoadingOverlay'

export default function ParticipationGate({ status, loading, error, postPending = false, requiresUnlock = true, embedded = false, externalLoading = false, onRefresh, onVote, onPosted, onComposerActivity }: {
  status: ParticipationStatus | null; loading: boolean; error: string
  postPending?: boolean
  requiresUnlock?: boolean; embedded?: boolean
  externalLoading?: boolean
  onRefresh: () => unknown; onVote: (id: string) => Promise<boolean>; onPosted: (postId?: string) => unknown
  onComposerActivity?: (activity: ComposerActivity) => void
}) {
  const colors = useColors()
  const [mode, setMode] = useState<'vote' | 'post'>('vote')
  const [selected, setSelected] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  useEffect(() => { setMode(requiresUnlock ? 'vote' : 'post') }, [status?.day, requiresUnlock])
  useEffect(() => { setSelected(status?.voteOptionId ?? null) }, [status?.day, status?.voteOptionId])
  const vote = async () => {
    if (!selected || sendingRef.current || status?.voteOptionId) return
    sendingRef.current = true; setSending(true)
    try { await onVote(selected) } finally { sendingRef.current = false; setSending(false) }
  }
  return <View testID="participation-gate" style={[s.card, embedded && s.embedded, { backgroundColor: colors.surface }]}>
    {postPending ? <>
      <Text style={[s.title, { color: colors.textPrimary }]}>등록한 한마디 확인 중</Text>
      <Text style={[s.info, { color: colors.textSecondary }]}>{error || '참여가 확인되면 나머지 일정이 열려요'}</Text>
      {loading ? <View style={s.pending}><AppSpinner /></View> : <TouchableOpacity style={s.retry} onPress={() => { void onRefresh() }}><Text style={{ color: colors.primaryDark }}>참여 상태 다시 확인</Text></TouchableOpacity>}
    </> : !status ? <>
      <Text style={[s.title, { color: colors.textPrimary }]}>{requiresUnlock ? '소개팅이 더 있어요' : '오늘 한마디'}</Text>
      {loading ? <View style={s.pending}><AppSpinner /><Text style={{ color: colors.textSecondary }}>참여 상태를 확인하고 있어요</Text></View> : <>
        <Text style={[s.info, { color: colors.textSecondary }]}>{error || '참여 상태를 확인하지 못했어요'}</Text>
        <TouchableOpacity style={s.retry} onPress={() => { void onRefresh() }}><Text style={{ color: colors.primaryDark }}>다시 확인</Text></TouchableOpacity>
      </>}
    </> : <>
      <Text style={[s.title, { color: colors.textPrimary }]}>{requiresUnlock ? '소개팅이 더 있어요' : '오늘 한마디'}</Text>
      <Text style={[s.info, { color: requiresUnlock ? colors.textPrimary : colors.textSecondary }]}>{requiresUnlock ? status.requiresFirstPost || mode === 'post' ? '한마디 하나 남기면 나머지 소개팅을 볼 수 있어요' : '투표 한 번이면 나머지 소개팅을 볼 수 있어요' : status.unlocked ? '오늘 참여 완료 · 아래 일정을 계속 볼 수 있어요' : '한마디는 커뮤니티에도 함께 보여요'}</Text>
      {!status.requiresFirstPost && <View style={s.tabs}>
        {(['vote', 'post'] as const).map(value => <TouchableOpacity key={value} onPress={() => setMode(value)} disabled={sending}
          accessibilityRole="tab" accessibilityState={{ selected: mode === value }} style={[s.tab, { backgroundColor: mode === value ? `${colors.primary}20` : colors.surfaceHigh }]}>
          <Text style={{ color: mode === value ? colors.primaryDark : colors.textSecondary }}>{value === 'vote' ? '투표' : '한마디'}</Text>
        </TouchableOpacity>)}
      </View>}
      {status.requiresFirstPost || mode === 'post' ? <View style={s.composer}>
        <BoardComposer submitLabel={requiresUnlock ? '등록하고 소개팅 더 보기' : '익명으로 남기기'} onActivityChange={onComposerActivity} showBusyOverlay={!externalLoading} onSent={postId => { void onPosted(postId) }} />
      </View> : <>
        <Text style={[s.question, { color: colors.textPrimary }]}>{status.question.question}</Text>
        {status.question.options.map(option => <TouchableOpacity key={option.id} onPress={() => setSelected(option.id)} disabled={sending || !!status.voteOptionId}
          accessibilityRole="radio" accessibilityState={{ checked: selected === option.id }} accessibilityLabel={option.label}
          style={[s.option, { borderColor: selected === option.id ? colors.primary : colors.border, backgroundColor: selected === option.id ? `${colors.primary}0D` : colors.surface }]}>
          <Text style={{ color: colors.textPrimary, fontSize: 14 }}>{option.label}</Text>
        </TouchableOpacity>)}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={status.voteOptionId ? '오늘 투표 완료' : requiresUnlock ? '투표하고 더보기' : '투표하기'} disabled={!selected || sending || !!status.voteOptionId} onPress={() => { void vote() }}
          style={[s.submit, { backgroundColor: colors.primary, opacity: selected ? 1 : 0.6 }]}>
          <Text style={s.submitText}>{status.voteOptionId ? '오늘 투표 완료' : requiresUnlock ? '투표하고 더보기' : '투표하기'}</Text>
        </TouchableOpacity>
      </>}
      {!!error && <><Text accessibilityRole="alert" style={[s.info, { color: colors.error }]}>{error}</Text>
        <TouchableOpacity onPress={() => { void onRefresh() }} style={s.retry}><Text style={{ color: colors.primaryDark }}>참여 상태 다시 확인</Text></TouchableOpacity></>}
    </>}
    <LoadingOverlay visible={sending && !externalLoading} />
  </View>
}
const s = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 14, marginBottom: 24, padding: 18, borderRadius: 18 },
  embedded: { marginHorizontal: 0, marginTop: 0, marginBottom: 0 },
  title: { fontSize: 18, fontWeight: '700' }, info: { fontSize: 13, lineHeight: 20, marginTop: 9 }, pending: { alignItems: 'center', gap: 12, paddingVertical: 24 },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 16 }, tab: { flex: 1, padding: 11, alignItems: 'center', borderRadius: 12 },
  question: { fontSize: 15, fontWeight: '600', lineHeight: 23, marginTop: 20, marginBottom: 12 },
  option: { borderWidth: 1, borderRadius: 12, padding: 13, marginBottom: 8 },
  submit: { minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 8 }, submitText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  composer: { marginHorizontal: -18, marginTop: 12 }, retry: { alignSelf: 'center', padding: 12 },
})
