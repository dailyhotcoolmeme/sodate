import AppPopup from './AppPopup'
import React, { useRef, useEffect, useState, useMemo } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useColors } from '@/hooks/useColors'
import { reportReview } from '@/lib/reviews'
import { reportPlaceReview } from '@/lib/placeReviews'
import { report as reportBoard } from '@/lib/board'

// 시중 표준 신고 사유 + 기타(직접 입력)
const REASONS = ['스팸/광고', '욕설·비방', '허위 정보', '음란·부적절한 내용', '기타'] as const
const ETC = '기타'
const DETAIL_MAX = 200

interface Props {
  visible: boolean
  onClose: () => void
  reviewId: string | null
  /**
   * 게시판에서 쓸 때 지정한다. 주면 후기가 아니라 이쪽으로 신고가 간다.
   * 사유 목록·화면 구조는 후기와 똑같이 두고, 제목·안내문의 대상 이름만
   * 신고 대상에 맞게 바꾼다(2026-08-01 — "후기 신고"로 고정돼 있던 걸 지적받아 고침).
   */
  /** 'content' = 첨부(사진+유튜브 링크 등) 전체를 한꺼번에 신고 — 2026-08-13 일반화. */
  board?: { type: 'post' | 'comment' | 'content'; id: string } | null
  /** 혼술바(매장) 후기 신고면 true — reviews Edge Function 대신 place_reviews RPC로 보낸다. */
  placeReview?: boolean
  /** 신고 완료 시 호출 (already: 이미 신고한 대상 여부) */
  onReported?: (already: boolean) => void
}

export default function ReportSheet({ visible, onClose, reviewId, board, placeReview, onReported }: Props) {
  const colors = useColors()

  const submittingRef = useRef(false)
  const completedRef = useRef(false)
  const [success, setSuccess] = useState<{ already: boolean } | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [detail, setDetail] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 열릴 때 초기화
  useEffect(() => {
    if (visible) {
      setSuccess(null)
      submittingRef.current = false
      completedRef.current = false
      setSelected(null)
      setDetail('')
      setError(null)
      setSubmitting(false)
    }
  }, [visible])

  const closeSheet = () => {
    if (submittingRef.current) return
    if (success && !completedRef.current) { completedRef.current = true; onReported?.(success.already) }
    onClose()
  }

  const isEtc = selected !== null && REASONS[selected] === ETC
  const detailTrim = detail.trim()
  const canSubmit = selected !== null && (!isEtc || detailTrim.length >= 2) && !submitting
  // 화면 구조·사유 목록은 후기와 게시판이 똑같이 쓰지만, 제목·안내문에 들어가는
  // 대상 이름은 실제 신고 대상에 맞게 보여준다 — 게시글을 신고하는데 "후기"라고
  // 뜨면 헷갈린다(오너 지적, 2026-08-01: 제목만 고쳤다가 안내문에 "후기"가 남아있던
  // 걸 또 지적받아 여기서 같이 뺐다).
  const subject = !board ? '후기'
    : board.type === 'comment' ? '댓글'
    : board.type === 'content' ? '첨부'
    : '게시글'
  const sheetTitle = `${subject} 신고`

  const handleSubmit = async () => {
    if (submittingRef.current || (!reviewId && !board)) return
    if (selected === null) { setError('신고 사유를 선택해주세요.'); return }
    if (isEtc && detailTrim.length < 2) { setError('기타 사유를 2자 이상 입력해주세요.'); return }
    submittingRef.current = true
    setSubmitting(true); setError(null)
    try {
      const reason = isEtc ? detailTrim : REASONS[selected]
      const result = board ? await reportBoard(board.type, board.id, reason)
        : placeReview ? await reportPlaceReview(reviewId!) : await reportReview(reviewId!, reason)
      if ('error' in result) { setError(result.error); return }
      setSuccess({ already: ('already' in result && result.already) === true })
    } catch { setError('연결을 확인하고 다시 시도해주세요') }
    finally { submittingRef.current = false; setSubmitting(false) }
  }

  const styles = useMemo(
    () =>
      StyleSheet.create({
        scrollContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12, gap: 10 },
        guide: { fontSize: 13, color: colors.textSecondary, lineHeight: 19, marginBottom: 4 },
        // 사유 행 — 선택은 테두리·배경으로 표시(직선 체크 우측)
        reasonRow: {
          flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
          paddingHorizontal: 16, paddingVertical: 15, borderRadius: 12,
          borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
        },
        reasonRowActive: { borderColor: colors.error, borderWidth: 2, backgroundColor: colors.error + '10' },
        reasonText: { fontSize: 15, color: colors.textPrimary, fontWeight: '500' },
        reasonTextActive: { color: colors.error, fontWeight: '700' },
        detailInput: {
          backgroundColor: colors.surfaceHigh, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
          fontSize: 15, color: colors.textPrimary, borderWidth: 1, borderColor: colors.border,
          minHeight: 80, textAlignVertical: 'top', marginTop: 2,
        },
        counterRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 6 },
        counterText: { fontSize: 12, color: colors.textTertiary },
        errorBox: { backgroundColor: colors.error + '18', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginTop: 4 },
        errorText: { fontSize: 13, color: colors.error, lineHeight: 19 },
        submitBtn: {
          backgroundColor: colors.error, borderRadius: 14, paddingVertical: 15,
          alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8,
        },
        submitBtnDisabled: { backgroundColor: colors.border },
        submitBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
        submitBtnTextDisabled: { color: colors.textTertiary },
      }),
    [colors]
  )

  return (
    <AppPopup visible={visible} title={success ? '신고 완료' : sheetTitle} cancelText={success ? '닫기' : '취소'} onClose={closeSheet} busy={submitting}
      cardStyle={{ paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 }}
      footer={<TouchableOpacity style={[styles.submitBtn, !success && !canSubmit && styles.submitBtnDisabled]}
        onPress={success ? closeSheet : handleSubmit} disabled={(!success && !canSubmit) || submitting} activeOpacity={0.85}>
        <Text style={[styles.submitBtnText, !success && !canSubmit && styles.submitBtnTextDisabled]}>{success ? '확인' : '신고하기'}</Text>
      </TouchableOpacity>}>
      {success ? <Text style={[styles.guide, { paddingHorizontal: 20, paddingVertical: 16 }]}>{success.already ? '이미 신고한 대상입니다' : '신고가 접수되었습니다. 검토 후 조치하겠습니다'}</Text> : <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            bounces={false}
          >
            <Text style={styles.guide}>부적절한 {subject}{subject === '댓글' || subject === '게시글' ? '을' : '를'} 신고해주세요. 신고 사유는 관리자 검토에 사용됩니다.</Text>

            {REASONS.map((r, i) => {
              const active = selected === i
              return (
                <TouchableOpacity
                  key={r}
                  style={[styles.reasonRow, active && styles.reasonRowActive]}
                  onPress={() => setSelected(i)}
                  activeOpacity={0.8}
                  disabled={submitting}
                >
                  <Text style={[styles.reasonText, active && styles.reasonTextActive]}>{r}</Text>
                  {active && <Ionicons name="checkmark-sharp" size={20} color={colors.error} />}
                </TouchableOpacity>
              )
            })}

            {isEtc && (
              <View>
                <TextInput
                  style={styles.detailInput}
                  placeholder="상세 사유를 입력해주세요 (2~200자)"
                  placeholderTextColor={colors.textTertiary}
                  value={detail}
                  onChangeText={setDetail}
                  maxLength={DETAIL_MAX}
                  multiline
                  editable={!submitting}
                  autoFocus
                />
                <View style={styles.counterRow}>
                  <Text style={styles.counterText}>{detailTrim.length} / {DETAIL_MAX}</Text>
                </View>
              </View>
            )}

            {error && (
              <View style={styles.errorBox}>
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}
          </ScrollView>}

    </AppPopup>
  )
}
