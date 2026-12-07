import React, { useEffect, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native'
import { Image } from 'expo-image'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useColors } from '@/hooks/useColors'
import { getAvatar } from '@/lib/avatars'
import { relativeThreadTime } from '@/lib/threadPresentation'
import { vote, toggleScrap, deletePost } from '@/lib/board'
import { getMyVotes, getScrappedIds, getMyPostIds } from '@/lib/boardIdentity'
import PostHtmlView from './PostHtmlView'
import type { BoardPostWithTag } from '@/hooks/useBoard'

export default function ThreadPostCard({ post, onBlock, onBusy, onChanged }: {
  post: BoardPostWithTag
  onBlock: () => void
  onBusy: (busy: boolean) => void
  onChanged: () => void
}) {
  const colors = useColors()
  const router = useRouter()
  const [myVote, setMyVote] = useState(0)
  const [count, setCount] = useState(post.upvotes)
  const [scrapped, setScrapped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [isMine, setIsMine] = useState(false)
  useEffect(() => { setCount(post.upvotes) }, [post.upvotes])
  useEffect(() => {
    let alive = true
    Promise.all([getMyVotes(), getScrappedIds(), getMyPostIds()]).then(([votes, ids, mine]) => {
      if (alive) { setMyVote(votes[post.id] ?? 0); setScrapped(ids.has(post.id)); setIsMine(mine.includes(post.id)) }
    })
    return () => { alive = false }
  }, [post.id])
  const avatar = getAvatar((post as BoardPostWithTag & { avatar_id?: string }).avatar_id)
  const open = () => router.push(`/board/${post.id}`)
  const confirmDelete = () => Alert.alert('글 삭제', '이 글을 삭제할까요? 댓글도 함께 사라집니다.', [
    { text: '취소', style: 'cancel' },
    { text: '삭제', style: 'destructive', onPress: async () => {
      if (busy) return
      setBusy(true); onBusy(true)
      try {
        const result = await deletePost(post.id)
        if ('error' in result) Alert.alert('알림', result.error)
        else onChanged()
      } catch { Alert.alert('알림', '연결을 확인하고 다시 시도해주세요') }
      finally { setBusy(false); onBusy(false) }
    } },
  ])
  const showMenu = () => Alert.alert('글 메뉴', undefined, isMine ? [
    { text: '수정', onPress: () => router.push(`/board/write?id=${post.id}`) },
    { text: '삭제', style: 'destructive', onPress: confirmDelete },
    { text: '취소', style: 'cancel' },
  ] : [
    { text: '글 보기', onPress: open },
    { text: '신고', onPress: open },
    { text: '작성자 차단', style: 'destructive', onPress: onBlock },
    { text: '취소', style: 'cancel' },
  ])
  const mutate = async (kind: 'vote' | 'scrap') => {
    if (busy) return
    setBusy(true); onBusy(true)
    try {
      if (kind === 'vote') {
        const result = await vote(post.id, 1)
        if ('error' in result) Alert.alert('알림', result.error)
        else { setCount((n) => Math.max(0, n + (result.my === 1 ? 1 : 0) - (myVote === 1 ? 1 : 0))); setMyVote(result.my) }
      } else {
        const result = await toggleScrap(post.id)
        if ('error' in result) Alert.alert('알림', result.error)
        else setScrapped(result.scrapped)
      }
    } catch { Alert.alert('알림', '연결을 확인하고 다시 시도해주세요') }
    finally { setBusy(false); onBusy(false) }
  }
  return (
    <View style={[s.card, { borderBottomColor: colors.divider }]}>
      <TouchableOpacity onPress={open} onLongPress={isMine ? undefined : onBlock} accessibilityLabel={`${post.nickname}의 글`} style={s.avatarSlot}>
        {avatar ? <Image source={avatar.source} style={s.avatar} contentFit="cover" /> : <View style={[s.avatar, s.fallback, { backgroundColor: colors.surfaceHigh }]}><Ionicons name="person" size={19} color={colors.textTertiary} /></View>}
      </TouchableOpacity>
      <View style={s.body}>
        <View style={s.meta}>
          <Text style={[s.nickname, { color: colors.textPrimary }]} numberOfLines={1}>{post.nickname}</Text>
          <Text style={[s.time, { color: colors.textTertiary }]}>{relativeThreadTime(post.created_at)}</Text>
          <TouchableOpacity style={s.more} hitSlop={9} accessibilityLabel="글 메뉴" disabled={busy} onPress={showMenu}><Ionicons name="ellipsis-horizontal" size={20} color={colors.textTertiary} /></TouchableOpacity>
        </View>
        {!!post.board_tags?.label && <Text style={[s.tag, { color: colors.primary }]}>{post.board_tags.label}</Text>}
        <TouchableOpacity activeOpacity={0.8} onPress={open} onLongPress={isMine ? undefined : onBlock}>
          <PostHtmlView content={post.content} textStyle={[s.text, { color: colors.textPrimary }]} colors={colors} />
        </TouchableOpacity>
        {!!post.image_urls?.length && (post.content_hidden ? <Text style={[s.moreText, { color: colors.textTertiary }]}>첨부 검수 중</Text> : <TouchableOpacity onPress={open}><Image source={{ uri: post.image_urls[0] }} contentFit="cover" style={s.photo} /><Text style={[s.moreText, { color: colors.textTertiary }]}>{post.image_urls.length > 1 ? `사진 ${post.image_urls.length}장 보기` : '사진 보기'}</Text></TouchableOpacity>)}
        {!!post.content_below && <TouchableOpacity activeOpacity={0.8} onPress={open}><PostHtmlView content={post.content_below} textStyle={[s.text, { color: colors.textPrimary }]} colors={colors} /></TouchableOpacity>}
        {!!post.link_urls?.length && !post.content_hidden && <TouchableOpacity onPress={open}><Text style={[s.moreText, { color: colors.primary }]}>첨부 링크 {post.link_urls.length}개 보기</Text></TouchableOpacity>}
        <View style={s.actions}>
          <TouchableOpacity disabled={busy} onPress={() => mutate('vote')} style={s.action} accessibilityLabel="추천" accessibilityState={{ selected: myVote === 1 }}><Ionicons name={myVote === 1 ? 'heart' : 'heart-outline'} size={21} color={myVote === 1 ? colors.primary : colors.textSecondary} /><Text style={[s.count, { color: colors.textSecondary }]}>{count}</Text></TouchableOpacity>
          <TouchableOpacity onPress={open} style={s.action} accessibilityLabel={`댓글 ${post.comment_count}개 보기`}><Ionicons name="chatbubble-outline" size={19} color={colors.textSecondary} /><Text style={[s.count, { color: colors.textSecondary }]}>{post.comment_count}</Text></TouchableOpacity>
          <TouchableOpacity disabled={busy} onPress={() => mutate('scrap')} style={[s.action, s.scrap]} accessibilityLabel={scrapped ? '스크랩 해제' : '스크랩'}><Ionicons name={scrapped ? 'bookmark' : 'bookmark-outline'} size={19} color={scrapped ? colors.primary : colors.textTertiary} /></TouchableOpacity>
        </View>
      </View>
    </View>
  )
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 18, borderBottomWidth: StyleSheet.hairlineWidth },
  avatarSlot: { paddingTop: 2 }, avatar: { width: 34, height: 34, borderRadius: 17 }, fallback: { alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minWidth: 0 }, meta: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 23 }, nickname: { fontSize: 13, fontWeight: '700', flexShrink: 1 }, time: { fontSize: 11 }, more: { marginLeft: 'auto' },
  tag: { fontSize: 12, marginTop: 3, marginBottom: 3 }, text: { fontSize: 15, lineHeight: 24, marginTop: 3 },
  moreText: { fontSize: 12, marginTop: 7 }, photo: { width: '100%', height: 210, borderRadius: 12, marginTop: 12 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 22, marginTop: 13 }, action: { flexDirection: 'row', gap: 6, alignItems: 'center', minHeight: 32 }, count: { fontSize: 12 }, scrap: { marginLeft: 'auto' },
})
