import React, { useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native'
import { useRouter } from 'expo-router'
import { useColors } from '@/hooks/useColors'
import { useMainMessages } from '@/hooks/useMainMessages'
import type { BoardPostWithTag } from '@/hooks/useBoard'
import type { useParticipationGate } from '@/hooks/useParticipationGate'
import ParticipationGate from './ParticipationGate'
import ThreadPostCard from './ThreadPostCard'
import ThreadItemMenu, { type ThreadMenuTarget } from './ThreadItemMenu'
import ThreadReplySheet from './ThreadReplySheet'
import AppSpinner from './AppSpinner'
import LoadingOverlay from './LoadingOverlay'
import LockedEventPreview from './LockedEventPreview'
import type { EventWithCompany } from '@/lib/supabase'
import { isParticipationUnlocked } from '@/lib/participation'

export default function HomeCommunityCard({ participation, requiresUnlock, nextEvents = [], onConfirmed }: {
  participation: ReturnType<typeof useParticipationGate>; requiresUnlock: boolean
  nextEvents?: EventWithCompany[]; onConfirmed?: () => void
}) {
  const colors = useColors(), router = useRouter(), messages = useMainMessages()
  const [expanded, setExpanded] = useState(false), [busy, setBusy] = useState(false)
  const [menu, setMenu] = useState<ThreadMenuTarget | null>(null)
  const [reply, setReply] = useState<BoardPostWithTag | null>(null)
  const openMenu = (post: BoardPostWithTag, mine: boolean, initialAction?: 'block') => setMenu({
    type: 'post', id: post.id, nickname: post.nickname, ownerToken: post.owner_token, mine,
    hasAttachments: !!(post.image_urls?.length || post.link_urls?.length), initialAction,
    onEdit: () => router.push(`/board/write?id=${post.id}`),
  })
  const posted = async (id?: string) => {
    setExpanded(false)
    // Independent reads: a failed feed refresh must not undo an earned unlock.
    void messages.refetch(id)
    if (await participation.posted()) { if (requiresUnlock) onConfirmed?.() }
  }
  return <View testID="home-community" style={[s.card, { backgroundColor: colors.surface }]}>
    <ParticipationGate embedded requiresUnlock={requiresUnlock} status={participation.status} loading={participation.loading}
      error={participation.error} postPending={participation.postPending} onRefresh={async () => {
        const next = await participation.refresh()
        if (requiresUnlock && isParticipationUnlocked(next)) onConfirmed?.()
      }} onVote={async id => {
        const success = await participation.vote(id)
        if (success && requiresUnlock) onConfirmed?.()
        return success
      }} onPosted={posted} />
    {requiresUnlock && <LockedEventPreview events={nextEvents} />}
    <View style={s.header}><Text style={[s.title, { color: colors.textPrimary }]}>오늘 한마디</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="한마디 새로고침" onPress={() => { void messages.refetch() }} disabled={busy || messages.loading}>
        <Text style={{ color: colors.textTertiary, fontSize: 12 }}>새로고침</Text>
      </TouchableOpacity>
    </View>
    {messages.error ? <View style={s.empty}><Text accessibilityRole="alert" style={{ color: colors.textSecondary }}>한마디를 불러오지 못했어요</Text>
      <TouchableOpacity onPress={() => { void messages.refetch() }}><Text style={{ color: colors.primaryDark, marginTop: 10 }}>다시 확인</Text></TouchableOpacity>
    </View> : messages.loading && !messages.posts.length ? <View style={s.empty}><AppSpinner /></View> : !messages.posts.length ?
      <Text style={[s.empty, { color: colors.textSecondary }]}>아직 한마디가 없어요</Text> : <>
        {messages.posts.slice(0, expanded ? 10 : 1).map(post => <ThreadPostCard key={post.id} post={post} onBusy={setBusy}
          onMenu={mine => openMenu(post, mine)} onBlock={() => openMenu(post, false, 'block')} onReply={() => setReply(post)} />)}
        {messages.posts.length > 1 && <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setExpanded(value => !value)} style={s.more}>
          <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{expanded ? '접기' : '한마디 더 보기'}</Text>
        </TouchableOpacity>}
      </>}
    {!!menu && <ThreadItemMenu target={menu} onClose={() => setMenu(null)} onChanged={() => { void messages.refetch() }} />}
    {!!reply && <ThreadReplySheet post={reply} onClose={() => setReply(null)} onSent={() => { setReply(null); void messages.refetch() }} />}
    <LoadingOverlay visible={busy} />
  </View>
}
const s = StyleSheet.create({
  card: { marginHorizontal: 16, marginTop: 14, marginBottom: 24, borderRadius: 18, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 8 },
  title: { fontSize: 18, fontWeight: '700' }, empty: { padding: 18, fontSize: 13, alignItems: 'center' },
  more: { alignItems: 'center', paddingVertical: 13 },
})
