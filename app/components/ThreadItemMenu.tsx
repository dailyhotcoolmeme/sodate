import React, { useEffect, useRef, useState } from 'react'
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '@/hooks/useColors'
import { deleteComment, deletePost, report } from '@/lib/board'
import { blockAuthor } from '@/lib/boardIdentity'
import AppSpinner from './AppSpinner'
import ReportSheet from './ReportSheet'

export type ThreadMenuTarget = {
  type: 'post' | 'comment'
  id: string
  nickname: string
  ownerToken: string
  mine: boolean
  onEdit?: () => void
  replyCount?: number
  hasAttachments?: boolean
  initialAction?: 'block'
}

type Props = {
  target: ThreadMenuTarget
  onClose: () => void
  onChanged: () => void
  onRemoved?: () => void
}

/** 피드·본문·답글에서 같은 메뉴와 확인 흐름을 사용한다. */
export default function ThreadItemMenu({ target, onClose, onChanged, onRemoved }: Props) {
  const colors = useColors()
  const insets = useSafeAreaInsets()
  const [visible, setVisible] = useState(true)
  const [mode, setMode] = useState<'menu' | 'delete' | 'block'>(target.initialAction ?? 'menu')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [reportTarget, setReportTarget] = useState<{ type: 'post' | 'comment' | 'content'; id: string } | null>(null)
  const afterDismiss = useRef<(() => void) | null>(null)
  const closing = useRef(false)
  const flushDismiss = () => {
    const next = afterDismiss.current
    afterDismiss.current = null
    next?.()
  }
  // iOS는 네이티브 모달이 닫힌 뒤에 다음 신고 모달/편집 화면을 연다.
  // Android는 visible=false가 반영된 커밋 이후 실행한다. 임의의 지연시간은 쓰지 않는다.
  useEffect(() => { if (!visible && Platform.OS !== 'ios') flushDismiss() }, [visible])
  const dismiss = (next = onClose) => {
    if (busyRef.current || closing.current) return
    closing.current = true
    afterDismiss.current = next
    setVisible(false)
  }
  const confirm = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      if (mode === 'block') {
        // 운영자 신고가 실패하면 차단 완료로 표시하지 않고 재시도할 수 있게 둔다.
        const result = await report(target.type, target.id, '사용자 차단')
        if ('error' in result) { setError(result.error); return }
        await blockAuthor(target.ownerToken, target.nickname)
      } else {
        const result = await (target.type === 'post' ? deletePost(target.id) : deleteComment(target.id))
        if ('error' in result) { setError(result.error); return }
      }
      busyRef.current = false
      dismiss(() => { onClose(); onChanged(); onRemoved?.() })
    } catch {
      setError('연결을 확인하고 다시 시도해주세요')
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }
  const row = (label: string, icon: React.ComponentProps<typeof Ionicons>['name'], action: () => void, destructive = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action} disabled={busy}
      style={({ pressed }) => [s.row, { backgroundColor: pressed ? colors.surfaceHigh : colors.surface }]}>
      <Text style={[s.label, { color: destructive ? colors.error : colors.textPrimary }]}>{label}</Text>
      <Ionicons name={icon} size={21} color={destructive ? colors.error : colors.textPrimary} />
    </Pressable>
  )
  const openReport = (type: 'post' | 'comment' | 'content') => dismiss(() => setReportTarget({ type, id: target.id }))
  const deleting = mode === 'delete'
  const subject = target.type === 'post' ? '글' : '답글'
  return <>
    <Modal visible={visible} transparent animationType="none" statusBarTranslucent navigationBarTranslucent
      onRequestClose={() => dismiss()} onDismiss={flushDismiss}>
      <View style={s.overlay} accessibilityViewIsModal onAccessibilityEscape={() => dismiss()}>
        <Pressable accessibilityRole="button" accessibilityLabel="메뉴 바깥 영역 닫기" style={StyleSheet.absoluteFill} onPress={() => dismiss()} disabled={busy} />
        <View style={[s.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={[s.group, { backgroundColor: colors.surface }]}>
            {mode === 'menu' ? (target.mine ? <>
              {row('수정', 'create-outline', () => dismiss(() => { onClose(); target.onEdit?.() }))}
              <View style={[s.divider, { backgroundColor: colors.divider }]} />
              {row('삭제', 'trash-outline', () => setMode('delete'), true)}
            </> : <>
              {row('신고', 'flag-outline', () => openReport(target.type))}
              {target.hasAttachments && <><View style={[s.divider, { backgroundColor: colors.divider }]} />{row('첨부 신고', 'images-outline', () => openReport('content'))}</>}
              <View style={[s.divider, { backgroundColor: colors.divider }]} />
              {row('작성자 차단', 'person-remove-outline', () => setMode('block'), true)}
            </>) : <>
              <View style={s.confirmText}>
                <Text accessibilityRole="header" style={[s.title, { color: colors.textPrimary }]}>{deleting ? `${subject}을 삭제할까요?` : `${target.nickname}님을 차단할까요?`}</Text>
                <Text style={[s.description, { color: colors.textSecondary }]}>{deleting
                  ? target.type === 'post' ? '이 글에 달린 답글도 함께 삭제됩니다' : target.replyCount ? `이 답글에 달린 답글 ${target.replyCount}개도 함께 삭제됩니다` : '삭제한 답글은 복구할 수 없습니다'
                  : '이 작성자의 글과 답글이 이 기기에서 숨겨지고 운영자에게 신고됩니다'}</Text>
                {!!error && <Text accessibilityRole="alert" style={[s.description, { color: colors.error }]}>{error}</Text>}
              </View>
              <View style={[s.divider, { backgroundColor: colors.divider }]} />
              {row(deleting ? '삭제하기' : '차단하기', deleting ? 'trash-outline' : 'person-remove-outline', confirm, true)}
            </>}
          </View>
          <Pressable accessibilityRole="button" onPress={() => dismiss()} disabled={busy}
            style={({ pressed }) => [s.cancel, { backgroundColor: pressed ? colors.surfaceHigh : colors.surface }]}>
            <Text style={[s.label, { color: colors.textPrimary }]}>취소</Text>
          </Pressable>
        </View>
        {busy && <View style={s.busy} accessibilityLabel="처리 중"><AppSpinner size={48} /></View>}
      </View>
    </Modal>
    {!!reportTarget && <ReportSheet visible reviewId={null} board={reportTarget}
      onClose={onClose} onReported={onChanged} />}
  </>
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.38)', justifyContent: 'flex-end' },
  sheet: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 12, gap: 8 },
  group: { borderRadius: 20, overflow: 'hidden' },
  row: { minHeight: 58, paddingHorizontal: 20, paddingVertical: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  label: { fontSize: 16, fontWeight: '600' },
  divider: { height: StyleSheet.hairlineWidth, marginHorizontal: 20 },
  cancel: { borderRadius: 20, minHeight: 54, justifyContent: 'center', alignItems: 'center' },
  confirmText: { padding: 22, gap: 10 },
  title: { fontSize: 18, fontWeight: '700' },
  description: { fontSize: 14, lineHeight: 21 },
  busy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
})
