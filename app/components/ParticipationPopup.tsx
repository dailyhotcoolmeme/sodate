import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Keyboard, Platform, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native'
import { Asset } from 'expo-asset'
import type Svg from 'react-native-svg'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useColors } from '@/hooks/useColors'
import { useDailyFortune } from '@/hooks/useDailyFortune'
import type { FortuneProfile } from '@/lib/loveFortune'
import { getAvatar } from '@/lib/avatars'
import { useAvatarStore } from '@/stores/avatarStore'
import { AppAlert } from '@/lib/appAlert'
import { setUpdateHold } from '@/lib/appUpdates'
import { captureFortuneCard, imageDataUri, shareFortuneImage } from '@/lib/fortuneShare'
import AppPopup from './AppPopup'
import AppSpinner from './AppSpinner'
import FortuneProfileForm, { type FortuneProfileFormHandle } from './FortuneProfileForm'
import { LoveFortuneCard } from './LoveFortuneCard'
import FortuneMethodInfo from './FortuneMethodInfo'
import BoardComposer from './BoardComposer'

export default function ParticipationPopup({ visible, onClose, continueToHome = false }: {
  visible: boolean; onClose: () => void; continueToHome?: boolean
}) {
  const colors = useColors(), router = useRouter(), fortune = useDailyFortune(), { width } = useWindowDimensions()
  const avatarId = useAvatarStore(s => s.avatarId), svg = useRef<Svg>(null)
  const [editing, setEditing] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [messageDirty, setMessageDirty] = useState(false), [posted, setPosted] = useState(false)
  const [art, setArt] = useState<{ avatar: string; logo: string } | null>(null)
  const [artError, setArtError] = useState(false), [artAttempt, setArtAttempt] = useState(0)
  const navigateAfterDismiss = useRef<'/board' | '/' | null>(null), opening = useRef(false), working = useRef(false), alive = useRef(true)
  const holding = useRef(false)
  const form = useRef<FortuneProfileFormHandle>(null)
  const closeRef = useRef(onClose); closeRef.current = onClose
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useFocusEffect(useCallback(() => () => { closeRef.current() }, []))
  useEffect(() => { if (visible) { opening.current = false; setEditing(false); setError(''); setPosted(false) } }, [visible])
  // 입력·저장 중 자동 OTA 재시작으로 초안이 사라지지 않도록 보류한다.
  useEffect(() => {
    const next = visible && (editing || !fortune.card || busy || messageDirty)
    if (next) { holding.current = true; setUpdateHold(true) }
    else if (holding.current) { holding.current = false; setUpdateHold(false) }
  }, [visible, editing, !!fortune.card, busy, messageDirty])
  useEffect(() => () => { if (holding.current) setUpdateHold(false) }, [])
  useEffect(() => {
    if (!visible || !fortune.card || editing) return
    let active = true; setArt(null); setArtError(false)
    const avatar = getAvatar(avatarId).source as { uri: string }
    const logo = async () => { const asset = await Asset.fromModule(require('../assets/logo-dating-wordmark.png')).downloadAsync(); return imageDataUri(asset.localUri || asset.uri) }
    Promise.all([imageDataUri(avatar.uri), logo()]).then(([a, l]) => { if (active) setArt({ avatar: a, logo: l }) })
      .catch(() => { if (active) setArtError(true) })
    return () => { active = false }
  }, [visible, !!fortune.card, editing, avatarId, artAttempt])
  const finishDismiss = () => {
    if (!navigateAfterDismiss.current) return
    const destination = navigateAfterDismiss.current
    navigateAfterDismiss.current = null
    router.push(destination)
  }
  useEffect(() => { if (!visible && Platform.OS !== 'ios') finishDismiss() }, [visible])
  const openCommunity = () => {
    if (opening.current || working.current) return
    opening.current = true; navigateAfterDismiss.current = '/board'; onClose()
  }
  const continueDating = () => {
    if (opening.current || busy) return
    if (continueToHome) { opening.current = true; navigateAfterDismiss.current = '/' }
    onClose()
  }
  const run = async (operation: () => Promise<void>) => {
    if (working.current) return
    working.current = true; setBusy(true); setError(''); Keyboard.dismiss()
    try { await operation() }
    catch (e) { if (alive.current && (e as Error)?.name !== 'AbortError') setError(e instanceof Error ? e.message : '다시 시도해주세요.') }
    finally { working.current = false; if (alive.current) setBusy(false) }
  }
  const save = (profile: FortuneProfile) => { void run(async () => { await fortune.view(profile); if (alive.current) setEditing(false) }) }
  const remove = () => AppAlert.alert('저장 정보 삭제', '이 기기에 저장한 출생 정보를 삭제할까요?', [
    { text: '닫기', style: 'cancel' }, { text: '삭제', style: 'destructive', onPress: () => { void run(async () => { await fortune.clear(); if (alive.current) setEditing(false) }) } },
  ])
  const share = () => { void run(async () => {
    if (!svg.current || !fortune.card || !art) throw new Error('카드 이미지를 불러온 뒤 다시 시도해주세요.')
    await shareFortuneImage(await captureFortuneCard(svg.current), fortune.card.date)
  }) }
  const formVisible = (fortune.loaded || (editing && !!fortune.error)) && (!fortune.card || editing)
  const footerAction = formVisible ? <TouchableOpacity accessibilityRole="button" onPress={() => form.current?.submit()} disabled={busy}
    style={[s.primary, { backgroundColor: colors.primary }]}><Text style={s.primaryLabel}>{editing && fortune.profile ? '저장하고 연애운 보기' : '오늘의 연애운 보기'}</Text></TouchableOpacity>
    : fortune.card && !editing ? <TouchableOpacity accessibilityRole="button" onPress={continueDating} disabled={busy}
        style={[s.primary, { backgroundColor: colors.primary }]}><Text style={s.primaryLabel}>소개팅 계속 보기</Text></TouchableOpacity> : undefined
  const displayError = error || fortune.calculationError
  const footer = footerAction ? <View style={{ gap: 8 }}>{!!displayError && <Text accessibilityRole="alert" style={{ color: colors.error, fontSize: 13 }}>{displayError}</Text>}{footerAction}</View> : undefined
  return <AppPopup visible={visible} title="오늘의 연애운" scroll busy={busy} onClose={onClose} onDismiss={finishDismiss}
    footer={footer}
    headerActions={fortune.card && !editing ? <TouchableOpacity accessibilityRole="button" onPress={() => { setEditing(true); setError('') }} disabled={busy} style={{ padding: 8 }}><Text style={{ color: colors.textSecondary, fontSize: 13 }}>정보 수정</Text></TouchableOpacity> : undefined}>
    {!fortune.loaded ? <View style={s.pending}>{fortune.error ? <><Text style={{ color: colors.error }}>{fortune.error}</Text><TouchableOpacity onPress={() => { void fortune.hydrate() }} style={s.retry}><Text style={{ color: colors.primaryDark }}>다시 불러오기</Text></TouchableOpacity>
      <TouchableOpacity onPress={() => setEditing(true)} style={s.retry}><Text style={{ color: colors.textSecondary }}>다시 입력</Text></TouchableOpacity>
      {editing && <FortuneProfileForm ref={form} profile={null} busy={busy} onSave={save} onError={setError} />}</> : <AppSpinner />}</View>
      : !fortune.profile || editing || !fortune.card ? <FortuneProfileForm ref={form} profile={fortune.profile} busy={busy} onSave={save} onError={setError}
        onCancel={fortune.card ? () => { setEditing(false); setError('') } : undefined} onDelete={fortune.profile ? remove : undefined} />
        : <View style={s.result}>
          <View style={{ width: Math.max(240, Math.min(480, width - 40)), borderRadius: 18, overflow: 'hidden', backgroundColor: fortune.card.palette === 'blue' ? '#F1F7FF' : '#FFF7FA' }}>
            <LoveFortuneCard ref={svg} card={fortune.card} width={Math.max(240, Math.min(480, width - 40))} avatarUri={art?.avatar} logoUri={art?.logo} />
            <BoardComposer key={`${fortune.card.date}-${fortune.card.score}-${fortune.card.title}`} inline
              fortuneContext={{ date: fortune.card.date, score: fortune.card.score, title: fortune.card.title }}
              accent={fortune.card.palette === 'blue' ? '#3976BC' : undefined}
              inputColor={fortune.card.palette === 'blue' ? '#354C67' : '#513E47'}
              onDraftChange={setMessageDirty} onBusyChange={setBusy} onSent={() => setPosted(true)} />
            {posted && <View style={s.sent}><Text accessibilityRole="alert" style={{ color: fortune.card.palette === 'blue' ? '#456D9B' : '#A64769', fontSize: 13 }}>커뮤니티에 등록했어요</Text>
              <TouchableOpacity accessibilityRole="button" onPress={openCommunity} disabled={busy} style={{ padding: 10 }}><Text style={{ color: colors.primaryDark, fontWeight: '600', fontSize: 13 }}>커뮤니티 보기</Text></TouchableOpacity></View>}
          </View>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="연애운 카드 공유" disabled={busy || !art} onPress={share}
            style={[s.share, { backgroundColor: colors.surfaceHigh, opacity: art ? 1 : .5 }]}>
            <Ionicons name="share-outline" size={18} color={colors.textPrimary} /><Text style={{ color: colors.textPrimary, fontWeight: '600' }}>{art ? '카드 공유' : artError ? '카드 이미지 불러오기 실패' : '카드 이미지 불러오는 중'}</Text>
          </TouchableOpacity>
          {artError && <TouchableOpacity accessibilityRole="button" onPress={() => setArtAttempt(v => v + 1)} style={s.retry}><Text style={{ color: colors.primaryDark }}>카드 이미지 다시 불러오기</Text></TouchableOpacity>}
          <FortuneMethodInfo />
        </View>}
    {!footer && !!displayError && <Text accessibilityRole="alert" style={[s.error, { color: colors.error }]}>{displayError}</Text>}
  </AppPopup>
}
const s = StyleSheet.create({
  result: { alignItems: 'center', paddingTop: 8, paddingBottom: 12, gap: 12 },
  sent: { paddingHorizontal: 14, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
  share: { minHeight: 44, width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12 },
  primary: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingVertical: 14 },
  primaryLabel: { color: '#fff', fontSize: 15, fontWeight: '700' },
  pending: { alignItems: 'center', padding: 24 }, error: { marginTop: 12, fontSize: 13 }, retry: { alignItems: 'center', padding: 12 },
})
