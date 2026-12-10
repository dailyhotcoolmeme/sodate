import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Keyboard, Platform } from 'react-native'
import { useFocusEffect } from 'expo-router'
import type { useParticipationGate } from '@/hooks/useParticipationGate'
import { isParticipationUnlocked } from '@/lib/participation'
import { AppAlert } from '@/lib/appAlert'
import AppPopup from './AppPopup'
import ParticipationGate from './ParticipationGate'
import type { ComposerActivity } from './BoardComposer'

export default function ParticipationPopup({ visible, participation, onClose, onConfirmed }: {
  visible: boolean; participation: ReturnType<typeof useParticipationGate>; onClose: () => void; onConfirmed: () => void
}) {
  const [busy, setBusy] = useState(false), [composerBusy, setComposerBusy] = useState(false)
  const busyRef = useRef(false), afterDismiss = useRef(false)
  const activity = useRef<ComposerActivity>({ hasDraft: false, sending: false, discard: () => {} })
  const onActivity = useCallback((value: ComposerActivity) => { activity.current = value; setComposerBusy(value.sending) }, [])
  const closeRef = useRef(onClose); closeRef.current = onClose
  // Terms links may leave Home; keep the unsubmitted composer draft for the next opening.
  useFocusEffect(useCallback(() => () => { closeRef.current() }, []))
  const finishDismiss = () => { if (afterDismiss.current) { afterDismiss.current = false; onConfirmed() } }
  useEffect(() => { if (!visible && Platform.OS !== 'ios') finishDismiss() }, [visible])
  const close = () => {
    if (busyRef.current || activity.current.sending) return
    Keyboard.dismiss()
    if (!activity.current.hasDraft) { onClose(); return }
    AppAlert.alert('한마디 작성을 취소할까요?', '작성 중인 내용은 저장되지 않습니다.', [
      { text: '계속 쓰기', style: 'cancel' },
      { text: '나가기', style: 'destructive', onPress: () => { activity.current.discard(); onClose() } },
    ])
  }
  const confirm = async (action: () => Promise<boolean>) => {
    if (busyRef.current) return false
    busyRef.current = true; setBusy(true)
    try {
      const success = await action()
      if (success) { Keyboard.dismiss(); afterDismiss.current = true; onClose() }
      return success
    } catch {
      AppAlert.alert('알림', '연결을 확인하고 다시 시도해주세요.')
      return false
    } finally { busyRef.current = false; setBusy(false) }
  }
  return <AppPopup visible={visible} title="소개팅 더 보기" scroll cardStyle={{ paddingHorizontal: 0, paddingTop: 0 }} onClose={close} onDismiss={finishDismiss} busy={busy || composerBusy}>
    <ParticipationGate embedded externalLoading status={participation.status} loading={participation.loading} error={participation.error}
      postPending={participation.postPending} onComposerActivity={onActivity}
      onVote={id => confirm(() => participation.vote(id))}
      onPosted={() => { activity.current.hasDraft = false; activity.current.sending = false; setComposerBusy(false); return confirm(participation.posted) }}
      onRefresh={() => confirm(async () => isParticipationUnlocked(await participation.refresh()))} />
  </AppPopup>
}
