import { Text } from '@/components/AppTypography'
import React, { useEffect, useRef, useState } from 'react'
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { useColors } from '@/hooks/useColors'
import { deleteComment, deletePost, report } from '@/lib/board'
import { blockAuthor } from '@/lib/boardIdentity'
import AppPopup from './AppPopup'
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
  const row = (label: string, action: () => void, destructive = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={action} disabled={busy}
      style={({ pressed }) => [s.row, { backgroundColor: pressed ? colors.surfaceHigh : colors.surface, borderBottomColor: colors.divider }]}>
      <Text style={[s.label, { color: destructive ? colors.error : colors.textPrimary }]}>{label}</Text>
    </Pressable>
  )
  const openReport = (type: 'post' | 'comment' | 'content') => dismiss(() => setReportTarget({ type, id: target.id }))
  const deleting = mode === 'delete'
  const subject = target.type === 'post' ? '글' : '답글'
  return <>
    <AppPopup visible={visible} onClose={() => dismiss()} onDismiss={flushDismiss}
      title={mode === 'menu' ? `${subject} 메뉴` : deleting ? `${subject} 삭제` : '작성자 차단'}
      busy={busy} backdropLabel="메뉴 바깥 영역 닫기"
      footer={mode !== 'menu' ? <Pressable accessibilityRole="button" onPress={confirm} disabled={busy}
        style={[s.confirmButton, { backgroundColor: colors.error }]}>
        <Text style={s.confirmButtonText}>{deleting ? '삭제하기' : '차단하기'}</Text>
      </Pressable> : undefined}>
      {mode === 'menu' ? (target.mine ? <>
        {row('수정', () => dismiss(() => { onClose(); target.onEdit?.() }))}
        {row('삭제', () => setMode('delete'), true)}
      </> : <>
        {row('신고', () => openReport(target.type))}
        {target.hasAttachments && row('첨부 신고', () => openReport('content'))}
        {row('작성자 차단', () => setMode('block'), true)}
      </>) : <>
        <Text style={[s.description, { color: colors.textSecondary }]}>{deleting
          ? target.type === 'post' ? '이 글에 달린 답글도 함께 삭제됩니다' : target.replyCount ? `이 답글에 달린 답글 ${target.replyCount}개도 함께 삭제됩니다` : '삭제한 답글은 복구할 수 없습니다'
          : '이 작성자의 글과 답글이 이 기기에서 숨겨지고 운영자에게 신고됩니다'}</Text>
        {!!error && <Text accessibilityRole="alert" style={[s.description, { color: colors.error }]}>{error}</Text>}
      </>}
    </AppPopup>
    {!!reportTarget && <ReportSheet visible reviewId={null} board={reportTarget}
      onClose={onClose} onReported={onChanged} />}
  </>
}

const s = StyleSheet.create({
  row: { minHeight: 50, paddingHorizontal: 0, paddingVertical: 14, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
  label: { fontSize: 15, fontWeight: '500' },
  confirmButton: { minHeight: 50, paddingVertical: 15, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  confirmButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  description: { fontSize: 13, lineHeight: 20 },
})
