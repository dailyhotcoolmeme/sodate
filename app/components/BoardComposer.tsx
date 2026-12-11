import { Text, TextInput } from '@/components/AppTypography'
import React, { useRef, useState, useEffect, useLayoutEffect } from 'react'
import { View, TouchableOpacity, StyleSheet, Keyboard, BackHandler, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useColors } from '@/hooks/useColors'
import { createPost } from '@/lib/board'
import { ensureNickname } from '@/lib/reviewIdentity'
import { getTermsAgreed, setTermsAgreed } from '@/lib/boardIdentity'
import { threadTitle } from '@/lib/threadPresentation'
import { fortunePostHeader, withFortunePost, type FortunePostContext } from '@/lib/fortunePost'
import { setUpdateHold } from '@/lib/appUpdates'
import { useParticipationStore } from '@/stores/participationStore'
import { AppAlert as Alert } from '@/lib/appAlert'
import LoadingOverlay from './LoadingOverlay'
import EmojiPicker, { insertEmojiAtSelection, type EmojiSelection } from './EmojiPicker'

// Keep an unfinished message across tab switches; write only on an explicit send.
let retainedDraft = ''
let fortuneDraft = { key: '', text: '' }
const INPUT_LINE_HEIGHT = 22
const INPUT_VERTICAL_PADDING = 9
const ACTION_SIZE = 36
// 버튼의 중심을 입력창 마지막 줄의 중심에 맞춘다. 한 줄일 때의 위치도 유지한다.
const ACTION_BOTTOM_INSET = INPUT_VERTICAL_PADDING + (INPUT_LINE_HEIGHT - ACTION_SIZE) / 2
export default function BoardComposer({ onSent, autoFocus = false, onFocused, fortuneContext, inline = false, accent, inputColor, onBusyChange, onDraftChange }: {
  onSent: (postId?: string) => void; autoFocus?: boolean; onFocused?: () => void
  fortuneContext?: FortunePostContext; inline?: boolean; accent?: string; inputColor?: string
  onBusyChange?: (busy: boolean) => void; onDraftChange?: (dirty: boolean) => void
}) {
  const colors = useColors()
  const router = useRouter()
  const draftKey = fortuneContext ? fortunePostHeader(fortuneContext) : ''
  const limit = 10000 - draftKey.length
  const tint = accent || colors.primary
  const [draft, setDraft] = useState(draftKey ? (fortuneDraft.key === draftKey ? fortuneDraft.text : '') : retainedDraft)
  const [inputHeight, setInputHeight] = useState(40)
  const displayedInputHeight = draft ? inputHeight : 40
  const [sending, setSending] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const input = useRef<TextInput>(null)
  const draftRef = useRef(draft)
  const selection = useRef<EmojiSelection | null>(null)
  const selectionToApply = useRef<EmojiSelection | null>(null)
  const sendingRef = useRef(false)
  const change = (value: string) => { if (draftKey) fortuneDraft = { key: draftKey, text: value }; else retainedDraft = value; draftRef.current = value; setDraft(value) }
  const focused = useRef(false)
  const dirty = useRef(false)
  dirty.current = !!draft.trim() || sending
  useFocusEffect(React.useCallback(() => {
    focused.current = true
    if (!inline) setUpdateHold(dirty.current)
    return () => { focused.current = false; if (!inline) setUpdateHold(false) }
  }, [inline]))
  useEffect(() => { if (!inline && focused.current) setUpdateHold(dirty.current); onDraftChange?.(!!draft.trim()) }, [draft, sending, inline, onDraftChange])
  useEffect(() => {
    if (!emojiOpen || Platform.OS === 'web') return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!focused.current) return false
      setEmojiOpen(false)
      return true
    })
    return () => sub.remove()
  }, [emojiOpen])
  useLayoutEffect(() => {
    if (!selectionToApply.current) return
    // Move the caret after the native value commit without focusing or opening the keyboard.
    input.current?.setNativeProps?.({ selection: selectionToApply.current })
    selectionToApply.current = null
  }, [draft])
  const chooseEmoji = (emoji: string) => {
    if (sendingRef.current) return
    const next = insertEmojiAtSelection(draftRef.current, selection.current, emoji)
    if (!next.inserted || next.text.length > limit) return
    selection.current = next.selection
    selectionToApply.current = next.selection
    change(next.text)
  }

  const send = async (consent = false) => {
    const content = draft.trim()
    if (!content || sendingRef.current) return
    sendingRef.current = true
    setSending(true); onBusyChange?.(true)
    try {
      if (!consent && !(await getTermsAgreed())) {
        Keyboard.dismiss()
        Alert.alert('게시물 이용약관', '욕설·비방, 광고·홍보, 연락처가 담긴 글은 허용되지 않습니다. 신고 접수 후 24시간 내 조치합니다.', [
          { text: '닫기', style: 'cancel' },
          { text: '이용약관 보기', variant: 'link', onPress: () => router.push('/terms') },
          { text: '동의하고 게시', onPress: () => { void send(true) } },
        ])
        return
      }
      if (consent) await setTermsAgreed()
      const nickname = await ensureNickname()
      const result = await createPost({ nickname, title: threadTitle(content), content: fortuneContext ? withFortunePost(content, fortuneContext) : content, tagId: null })
      if ('error' in result) { Alert.alert('알림', result.error); return }
      if (typeof result.id !== 'string' || !result.id.trim()) { Alert.alert('알림', '등록 결과를 확인하지 못했어요. 다시 확인해주세요.'); return }
      await useParticipationStore.getState().recordPost(result.id)
      change('')
      selection.current = null
      setEmojiOpen(false)
      setInputHeight(40)
      Keyboard.dismiss()
      onSent(result.id)
    } catch {
      Alert.alert('알림', '등록하지 못했어요. 연결을 확인하고 다시 시도해주세요.')
    } finally {
      sendingRef.current = false
      setSending(false); onBusyChange?.(false)
    }
  }
  const enabled = !!draft.trim() && !sending
  return <>
    <View style={[s.bar, { backgroundColor: colors.background, borderTopColor: colors.divider }, inline && s.inline]}>
      {emojiOpen && <EmojiPicker onSelect={chooseEmoji} onClose={() => setEmojiOpen(false)} disabled={sending} />}
      <View style={[s.field, { backgroundColor: `${tint}${colors.background === '#0F0F0F' ? '1A' : '14'}` }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="이모지 선택" accessibilityState={{ expanded: emojiOpen, disabled: sending }}
          disabled={sending} onPress={() => { Keyboard.dismiss(); setEmojiOpen(open => !open) }} activeOpacity={0.7} style={s.emojiToggle}>
          <Ionicons name={emojiOpen ? 'happy' : 'happy-outline'} size={25} color={accent || colors.primaryDark} />
        </TouchableOpacity>
        <View style={[s.inputWrap, { height: displayedInputHeight }]}>
        <TextInput
          ref={input}
          accessibilityLabel="오늘 한마디"
          value={draft} onChangeText={value => { selection.current = null; change(value) }} multiline maxLength={limit} editable={!sending}
          onSelectionChange={e => { selection.current = e.nativeEvent.selection }}
          autoFocus={autoFocus} onFocus={() => { setEmojiOpen(false); onFocused?.() }}
          underlineColorAndroid="transparent" autoCorrect={false} spellCheck={false}
          selectionColor={tint} cursorColor={tint}
          onContentSizeChange={e => setInputHeight(Math.max(40, Math.min(132, e.nativeEvent.contentSize.height)))}
          style={[s.input, { color: inputColor || colors.textPrimary, height: displayedInputHeight, textAlignVertical: displayedInputHeight > 40 ? 'top' : 'center' }]}
        />
        {!draft && <Text pointerEvents="none" accessible={false} importantForAccessibility="no"
          style={[s.placeholder, { color: accent || (colors.background === '#0F0F0F' ? colors.primary : colors.primaryDark) }]}>오늘 한마디</Text>}
        </View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="한마디 전송" accessibilityState={{ disabled: !enabled }}
          disabled={!enabled} onPress={() => { void send() }} activeOpacity={0.75}
          style={[s.send, { backgroundColor: tint, opacity: enabled ? 1 : 0.6 }]}>
          <Ionicons name="arrow-up" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
    {!inline && <LoadingOverlay visible={sending} />}
  </>
}
const s = StyleSheet.create({
  bar: { paddingHorizontal: 16, paddingTop: 9, paddingBottom: 14, borderTopWidth: StyleSheet.hairlineWidth },
  inline: { backgroundColor: 'transparent', borderTopWidth: 0, paddingHorizontal: 12, paddingTop: 0, paddingBottom: 14 },
  field: { flexDirection: 'row', alignItems: 'flex-end', borderRadius: 24, paddingLeft: 7, paddingRight: 5, paddingVertical: 4, gap: 8 },
  emojiToggle: { width: ACTION_SIZE, height: ACTION_SIZE, marginBottom: ACTION_BOTTOM_INSET, alignItems: 'center', justifyContent: 'center' },
  inputWrap: { flex: 1, minWidth: 0, position: 'relative' },
  placeholder: { position: 'absolute', left: 0, right: 0, top: INPUT_VERTICAL_PADDING, fontSize: 15, lineHeight: INPUT_LINE_HEIGHT, includeFontPadding: false, fontWeight: '400' },
  input: { flex: 1, fontSize: 15, lineHeight: INPUT_LINE_HEIGHT, paddingVertical: INPUT_VERTICAL_PADDING, includeFontPadding: false, borderWidth: 0, borderColor: 'transparent', outlineStyle: 'solid', outlineWidth: 0, outlineColor: 'transparent' },
  send: { width: ACTION_SIZE, height: ACTION_SIZE, marginBottom: ACTION_BOTTOM_INSET, borderRadius: ACTION_SIZE / 2, alignItems: 'center', justifyContent: 'center' },

})
