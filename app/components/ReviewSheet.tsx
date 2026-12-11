import { Text, TextInput } from '@/components/AppTypography'
import AppPopup from './AppPopup'
import React, { useEffect, useState, useMemo } from 'react'
import { View, StyleSheet, TouchableOpacity, Keyboard } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useColors } from '@/hooks/useColors'
import { submitReview, updateReview, type SubmittedReview } from '@/lib/reviews'
import { submitPlaceReview, updatePlaceReview } from '@/lib/placeReviews'
import { getLastNickname, getLastGender, type ReviewGender } from '@/lib/reviewIdentity'
import { getTermsAgreed, setTermsAgreed } from '@/lib/boardIdentity'

const GENDER_OPTIONS: { value: ReviewGender; label: string }[] = [
  { value: 'male', label: '남성' },
  { value: 'female', label: '여성' },
]

const NICK_MIN = 2
const NICK_MAX = 20
const CONTENT_MIN = 5
const CONTENT_MAX = 1000

export interface ReviewSheetInitial {
  id: string
  author_name: string | null
  rating: number | null
  content: string
  gender?: ReviewGender | null
}

interface Props {
  visible: boolean
  onClose: () => void
  companyId?: string
  /** 후기를 작성한 일정. 서버가 이 id로 모임명을 읽어 함께 저장한다(수정 시엔 불필요). */
  eventId?: string
  /** 혼술바(매장) 후기면 placeId 지정 — place_reviews 에 저장하고 성별 입력을 뺀다. */
  placeId?: string
  /** 편집 모드일 때 기존 후기를 넘기면 프리필 + 수정 동작 */
  initial?: ReviewSheetInitial | null
  /** 작성/수정 성공 시 호출(목록 새로고침용) */
  onDone?: (review: SubmittedReview) => void
}

export default function ReviewSheet({ visible, onClose, companyId, eventId, placeId, initial, onDone }: Props) {
  const isPlace = !!placeId
  const colors = useColors()
  const router = useRouter()
  const isEdit = !!initial

  const [nickname, setNickname] = useState('')
  const [gender, setGender] = useState<ReviewGender | null>(null)
  const [rating, setRating] = useState(0)
  const [content, setContent] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // ⚠️(2026-08-26) 후기도 이용자 제작 콘텐츠(UGC)인데 게시판(app/board/write.tsx)에만
  // 약관 동의 절차가 있고 여기엔 없었다 — 애플 심사지침 1.2는 후기도 UGC로 본다.
  // 게시판과 같은 저장키(boardIdentity)를 공유해서, 한쪽에서 이미 동의했으면 다시 묻지
  // 않는다(같은 '게시물 관련 이용약관'에 대한 동의라 따로 받을 이유가 없다).
  // 수정(isEdit)은 이미 동의하고 쓴 글을 고치는 것이라 묻지 않는다.
  const [agreed, setAgreed] = useState(false)
  const [initiallyAgreed, setInitiallyAgreed] = useState(false)
  const [agreedLoaded, setAgreedLoaded] = useState(false)

  // 열릴 때 프리필/초기화
  useEffect(() => {
    if (visible) {
      setNickname(initial?.author_name ?? '')
      setGender(initial?.gender ?? null)
      setRating(initial?.rating ?? 0)
      setContent(initial?.content ?? '')
      setError(null)
      setSubmitting(false)
      setAgreedLoaded(false)
      getTermsAgreed().then((v) => { setAgreed(v); setInitiallyAgreed(v); setAgreedLoaded(true) })
      // 신규 작성이면 마지막에 쓴 닉네임·성별 자동 세팅(둘 다 수정 가능)
      if (!initial) {
        getLastNickname().then((last) => {
          if (last) setNickname((cur) => (cur ? cur : last))
        })
        getLastGender().then((last) => {
          if (last) setGender((cur) => cur ?? last)
        })
      }
    }
  }, [visible, initial])

  const closeSheet = () => { if (!submitting) { Keyboard.dismiss(); onClose() } }

  const nick = nickname.trim()
  const body = content.trim()
  const nickValid = nick.length >= NICK_MIN && nick.length <= NICK_MAX
  const ratingValid = rating >= 1 && rating <= 5
  const contentValid = body.length >= CONTENT_MIN && body.length <= CONTENT_MAX
  const genderValid = isPlace || gender === 'male' || gender === 'female'  // 매장 후기는 성별 없음
  // 신규 작성이면서 아직 동의한 적 없으면 체크해야 등록 가능(수정은 해당 없음).
  const needAgree = !isEdit && agreedLoaded && !initiallyAgreed
  const agreeValid = !needAgree || agreed
  const canSubmit = nickValid && genderValid && ratingValid && contentValid && agreeValid && !submitting

  const handleSubmit = async () => {
    if (submitting) return
    // 비활성 대신 무엇이 빠졌는지 안내
    if (!nickValid) { setError('MY에서 닉네임을 먼저 설정해주세요.'); return }
    if (!genderValid) { setError('성별을 선택해주세요.'); return }
    if (!ratingValid) { setError('별점을 선택해주세요.'); return }
    if (!contentValid) { setError('후기를 5자 이상 입력해주세요.'); return }
    if (!agreeValid) { setError('게시물 관련 이용약관에 동의해주세요.'); return }
    setSubmitting(true)
    setError(null)
    const result = isPlace
      ? (isEdit
          ? await updatePlaceReview({ reviewId: initial!.id, nickname: nick, rating, content: body })
          : await submitPlaceReview({ placeId: placeId!, nickname: nick, rating, content: body }))
      : (isEdit
          ? await updateReview({ reviewId: initial!.id, nickname: nick, rating, content: body, gender: gender! })
          : await submitReview({ companyId: companyId!, eventId, nickname: nick, rating, content: body, gender: gender! }))
    if ('error' in result) {
      setError(result.error)
      setSubmitting(false)
      return
    }
    if (needAgree) await setTermsAgreed()
    setSubmitting(false)
    onDone?.(result.review)
    closeSheet()
  }

  const styles = useMemo(
    () =>
      StyleSheet.create({
        scrollContent: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 12, gap: 18 },
        fieldLabel: { fontSize: 14, fontWeight: '700', color: colors.textPrimary, marginBottom: 8 },
        input: {
          backgroundColor: colors.surfaceHigh,
          borderRadius: 12,
          paddingHorizontal: 14,
          paddingVertical: 12,
          fontSize: 15,
          color: colors.textPrimary,
          borderWidth: 1,
          borderColor: colors.border,
        },
        textArea: { minHeight: 120, textAlignVertical: 'top' },
        // 닉네임 읽기전용(MY 공용) — 입력칸과 같은 높이·테두리.
        nickReadonly: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.surfaceHigh, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.border },
        nickReadonlyText: { flex: 1, fontSize: 15, color: colors.textPrimary, fontWeight: '600' },
        // 닉네임:성별 = 1.4:1 — 좁은 화면(320)에서도 성별 버튼 하나가 50px 이상 확보돼
        // '남성'/'여성'을 줄임말 없이 온전히 넣을 수 있다.
        identityRow: { flexDirection: 'row', gap: 10 },
        nickField: { flex: 1.4, minWidth: 0 },
        genderField: { flex: 1, minWidth: 0 },
        genderRow: { flexDirection: 'row', gap: 8 },
        genderBtn: {
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          // 입력칸과 같은 높이/모양(paddingVertical·borderRadius·borderWidth 동일)
          paddingVertical: 12,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surfaceHigh,
        },
        genderBtnOn: { borderColor: colors.primary, backgroundColor: colors.primary + '14' },
        genderBtnText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
        genderBtnTextOn: { color: colors.primary, fontWeight: '700' },
        starRow: { flexDirection: 'row', gap: 6 },
        counterRow: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 6 },
        counterText: { fontSize: 12, color: colors.textTertiary },
        errorBox: {
          backgroundColor: colors.error + '18',
          borderRadius: 10,
          paddingHorizontal: 14,
          paddingVertical: 10,
        },
        errorText: { fontSize: 13, color: colors.error, lineHeight: 19 },
        // 약관 동의 줄 — 게시판 글쓰기(app/board/write.tsx)와 완전히 같은 규격.
        agreeRow: {
          flexDirection: 'row', alignItems: 'flex-start', gap: 8,
          backgroundColor: colors.surfaceHigh, borderRadius: 12, padding: 12,
        },
        agreeCheck: { paddingTop: 1 },
        agreeText: { flex: 1, fontSize: 12.5, color: colors.textSecondary, lineHeight: 18 },
        agreeLink: { color: colors.primary, fontWeight: '700' },
        submitBtn: {
          backgroundColor: colors.primary,
          borderRadius: 14,
          paddingVertical: 15,
          alignItems: 'center',
          flexDirection: 'row',
          justifyContent: 'center',
          gap: 8,
        },
        submitBtnDisabled: { backgroundColor: colors.border },
        submitBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
        submitBtnTextDisabled: { color: colors.textTertiary },
      }),
    [colors]
  )

  return (
    <AppPopup visible={visible} scroll title={isEdit ? '후기 수정' : '후기 작성'} onClose={closeSheet} busy={submitting}
      cardStyle={{ paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 }}
      footer={<TouchableOpacity style={[styles.submitBtn, !canSubmit && styles.submitBtnDisabled]} onPress={handleSubmit}
        disabled={!canSubmit || submitting} activeOpacity={0.85}>
        <Text style={[styles.submitBtnText, !canSubmit && styles.submitBtnTextDisabled]}>{isEdit ? '수정 완료' : '후기 등록'}</Text>
      </TouchableOpacity>}>
      <View style={styles.scrollContent}>
              {/* 닉네임 + 성별 — 둘 다 작성자 정보라 한 줄에 둔다(시트가 한 칸 짧아져 키보드 여유 확보).
                  성별은 닉네임처럼 기기에 기억돼 다음 작성부터 자동 선택된다. */}
              <View style={styles.identityRow}>
                <View style={styles.nickField}>
                  <Text style={styles.fieldLabel}>닉네임</Text>
                  {/* MY 공용 닉네임(여기선 수정 불가, 2026-08-23 오너 지시). 없으면 MY에서 먼저 설정.
                      ⚠️ 예전엔 눌러도 아무 반응이 없어 "MY" 라고 적어놓고 갈 방법을 안 준 꼴이었다
                         (2026-09-01 오너 지적). 이제 누르면 시트를 닫고 MY 로 보내 팝업까지 띄운다. */}
                  <TouchableOpacity
                    style={styles.nickReadonly}
                    activeOpacity={0.7}
                    onPress={() => { closeSheet(); router.push('/my?edit=nick') }}
                  >
                    <Text style={styles.nickReadonlyText} numberOfLines={1}>{nickname || '미설정'}</Text>
                    <Ionicons name="pencil" size={13} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>
                {!isPlace && (
                <View style={styles.genderField}>
                  <Text style={styles.fieldLabel}>성별</Text>
                  <View style={styles.genderRow}>
                    {GENDER_OPTIONS.map((opt) => {
                      const on = gender === opt.value
                      return (
                        <TouchableOpacity
                          key={opt.value}
                          style={[styles.genderBtn, on && styles.genderBtnOn]}
                          onPress={() => setGender(opt.value)}
                          disabled={submitting}
                          activeOpacity={0.7}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: on }}
                          accessibilityLabel={opt.label}
                        >
                          {/* 버튼이 좁아도 두 줄로 늘어나 입력칸과 높이가 어긋나지 않게 한 줄로 못박는다. */}
                          <Text
                            style={[styles.genderBtnText, on && styles.genderBtnTextOn]}
                            numberOfLines={1}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      )
                    })}
                  </View>
                </View>
                )}
              </View>

              {/* 별점 */}
              <View>
                <Text style={styles.fieldLabel}>별점</Text>
                <View style={styles.starRow}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <TouchableOpacity
                      key={n}
                      onPress={() => setRating(n)}
                      hitSlop={4}
                      disabled={submitting}
                      accessibilityLabel={`별점 ${n}점`}
                    >
                      <Ionicons
                        name={n <= rating ? 'star' : 'star-outline'}
                        size={34}
                        color={n <= rating ? '#FFB800' : colors.border}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* 후기 내용 */}
              <View>
                <Text style={styles.fieldLabel}>후기 내용</Text>
                <TextInput
                  style={[styles.input, styles.textArea]}
                  placeholder="솔직한 후기를 남겨주세요 (5~1000자)"
                  placeholderTextColor={colors.textTertiary}
                  value={content}
                  onChangeText={setContent}
                  maxLength={CONTENT_MAX}
                  multiline
                  editable={!submitting}
                />
                <View style={styles.counterRow}>
                  <Text style={styles.counterText}>
                    {body.length} / {CONTENT_MAX}
                  </Text>
                </View>
              </View>

              {/* 게시물 관련 이용약관 동의(애플 1.2 UGC 요건) — 게시판 글쓰기와 같은
                  문구·같은 저장키. 이미 동의한 적 있으면 이 줄 자체가 안 뜬다. */}
              {needAgree && (
                <View style={styles.agreeRow}>
                  <TouchableOpacity style={styles.agreeCheck} onPress={() => setAgreed((v) => !v)} hitSlop={8} disabled={submitting}>
                    <Ionicons
                      name={agreed ? 'checkbox' : 'square-outline'}
                      size={20}
                      color={agreed ? colors.primary : colors.textTertiary}
                    />
                  </TouchableOpacity>
                  <Text style={styles.agreeText}>
                    게시물 관련{' '}
                    <Text style={styles.agreeLink} onPress={() => { closeSheet(); router.push('/terms') }}>
                      이용약관
                    </Text>
                    에 동의합니다. (무관용 원칙, 신고 접수 후 24시간 내 조치)
                  </Text>
                </View>
              )}

              {error && (
                <View style={styles.errorBox}>
                  <Text style={styles.errorText}>{error}</Text>
                </View>
              )}
      </View>
    </AppPopup>
  )
}
