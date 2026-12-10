import React, { useRef, useState, useEffect, useLayoutEffect } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Keyboard, BackHandler, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useColors } from '@/hooks/useColors'
import { createPost } from '@/lib/board'
import { ensureNickname } from '@/lib/reviewIdentity'
import { getTermsAgreed, setTermsAgreed } from '@/lib/boardIdentity'
import { threadTitle } from '@/lib/threadPresentation'
import { setUpdateHold } from '@/lib/appUpdates'
import { AppAlert as Alert } from '@/lib/appAlert'
import LoadingOverlay from './LoadingOverlay'
import EmojiPicker, { insertEmojiAtSelection, type EmojiSelection } from './EmojiPicker'

// Keep an unfinished message across tab switches; write only on an explicit send.
let retainedDraft = ''
export type ComposerActivity = { hasDraft: boolean; sending: boolean; discard: () => void }
export default function BoardComposer({ onSent, submitLabel, onActivityChange, showBusyOverlay = true }: { onSent: (postId?: string) => void; submitLabel?: string; onActivityChange?: (activity: ComposerActivity) => void; showBusyOverlay?: boolean }) {
  const colors = useColors()
  const router = useRouter()
  const [draft, setDraft] = useState(retainedDraft)
  const [inputHeight, setInputHeight] = useState(40)
  const [sending, setSending] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const input = useRef<TextInput>(null)
  const draftRef = useRef(draft)
  const selection = useRef<EmojiSelection | null>(null)
  const selectionToApply = useRef<EmojiSelection | null>(null)
  const sendingRef = useRef(false)
  const change = (value: string) => { retainedDraft = value; draftRef.current = value; setDraft(value) }
  useLayoutEffect(() => { onActivityChange?.({ hasDraft: !!draft.trim(), sending, discard: () => change('') }) }, [draft, sending, onActivityChange])
  const focused = useRef(false)
  const dirty = useRef(false)
  dirty.current = !!draft.trim() || sending
  useFocusEffect(React.useCallback(() => {
    focused.current = true
    setUpdateHold(dirty.current)
    return () => { focused.current = false; setUpdateHold(false) }
  }, []))
  useEffect(() => { if (focused.current) setUpdateHold(dirty.current) }, [draft, sending])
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
    if (!next.inserted) return
    selection.current = next.selection
    selectionToApply.current = next.selection
    change(next.text)
  }

  const send = async (consent = false) => {
    const content = draft.trim()
    if (!content || sendingRef.current) return
    sendingRef.current = true
    try {
      if (!consent && !(await getTermsAgreed())) {
        Keyboard.dismiss()
        Alert.alert('게시물 이용약관', '욕설·비방, 광고·홍보, 연락처가 담긴 글은 허용되지 않습니다. 신고 접수 후 24시간 내 조치합니다.', [
          { text: '닫기', style: 'cancel' },
          { text: '이용약관', onPress: () => router.push('/terms') },
          { text: '동의하고 게시', onPress: () => { void send(true) } },
        ])
        return
      }
      setSending(true)
      if (consent) await setTermsAgreed()
      const nickname = await ensureNickname()
      const result = await createPost({ nickname, title: threadTitle(content), content, tagId: null })
      if ('error' in result) { Alert.alert('알림', result.error); return }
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
      setSending(false)
    }
  }
  const enabled = !!draft.trim() && !sending
  return <>
    <View style={[s.bar, { backgroundColor: submitLabel ? colors.surface : colors.background, borderTopColor: submitLabel ? 'transparent' : colors.divider }]}>
      {emojiOpen && <EmojiPicker onSelect={chooseEmoji} onClose={() => setEmojiOpen(false)} disabled={sending} />}
      <View style={[s.field, { backgroundColor: `${colors.primary}${colors.background === '#0F0F0F' ? '1A' : '14'}` }]}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="이모지 선택" accessibilityState={{ expanded: emojiOpen, disabled: sending }}
          disabled={sending} onPress={() => { Keyboard.dismiss(); setEmojiOpen(open => !open) }} activeOpacity={0.7} style={s.emojiToggle}>
          <Ionicons name={emojiOpen ? 'happy' : 'happy-outline'} size={25} color={colors.primaryDark} />
        </TouchableOpacity>
        <TextInput
          ref={input}
          accessibilityLabel="오늘 한마디" placeholder="오늘 한마디" placeholderTextColor={colors.background === '#0F0F0F' ? colors.primary : colors.primaryDark}
          value={draft} onChangeText={value => { selection.current = null; change(value) }} multiline maxLength={10000} editable={!sending}
          onSelectionChange={e => { selection.current = e.nativeEvent.selection }}
          onFocus={() => setEmojiOpen(false)}
          underlineColorAndroid="transparent" autoCorrect={false} spellCheck={false}
          onContentSizeChange={e => setInputHeight(Math.max(40, Math.min(132, e.nativeEvent.contentSize.height)))}
          style={[s.input, { color: colors.textPrimary, height: inputHeight, textAlignVertical: inputHeight > 40 ? 'top' : 'center' }]}
        />
        {!submitLabel && <TouchableOpacity accessibilityRole="button" accessibilityLabel="한마디 전송" accessibilityState={{ disabled: !enabled }}
          disabled={!enabled} onPress={() => { void send() }} activeOpacity={0.75}
          style={[s.send, { backgroundColor: colors.primary, opacity: enabled ? 1 : 0.6 }]}>
          <Ionicons name="arrow-up" size={22} color="#fff" />
        </TouchableOpacity>}
      </View>
      {!!submitLabel && <TouchableOpacity accessibilityRole="button" accessibilityLabel={submitLabel} accessibilityState={{ disabled: !enabled }}
        disabled={!enabled} onPress={() => { void send() }} activeOpacity={0.75}
        style={[s.labeledSend, { backgroundColor: colors.primary, opacity: enabled ? 1 : 0.6 }]}>
        <Text style={s.labeledSendText}>{submitLabel}</Text>
      </TouchableOpacity>}
    </View>
    <LoadingOverlay visible={sending && showBusyOverlay} />
  </>
}
const s = StyleSheet.create({
  bar: { paddingHorizontal: 16, paddingTop: 9, paddingBottom: 14, borderTopWidth: StyleSheet.hairlineWidth },
  field: { flexDirection: 'row', alignItems: 'center', borderRadius: 24, paddingLeft: 7, paddingRight: 5, paddingVertical: 4, gap: 8 },
  emojiToggle: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, fontSize: 15, lineHeight: 22, paddingVertical: 9, includeFontPadding: false },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  labeledSend: { minHeight: 46, borderRadius: 14, marginTop: 10, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10 },
  labeledSendText: { color: '#fff', fontSize: 14, fontWeight: '700' },
})
