import React, { useRef, useState, useEffect } from 'react'
import { View, TextInput, TouchableOpacity, StyleSheet, Keyboard } from 'react-native'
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

// Keep an unfinished message across tab switches; write only on an explicit send.
let retainedDraft = ''
export default function BoardComposer({ onSent }: { onSent: () => void }) {
  const colors = useColors()
  const router = useRouter()
  const [draft, setDraft] = useState(retainedDraft)
  const [inputHeight, setInputHeight] = useState(40)
  const [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  const change = (value: string) => { retainedDraft = value; setDraft(value) }
  const focused = useRef(false)
  const dirty = useRef(false)
  dirty.current = !!draft.trim() || sending
  useFocusEffect(React.useCallback(() => {
    focused.current = true
    setUpdateHold(dirty.current)
    return () => { focused.current = false; setUpdateHold(false) }
  }, []))
  useEffect(() => { if (focused.current) setUpdateHold(dirty.current) }, [draft, sending])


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
      setInputHeight(40)
      Keyboard.dismiss()
      onSent()
    } catch {
      Alert.alert('알림', '등록하지 못했어요. 연결을 확인하고 다시 시도해주세요.')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }
  const enabled = !!draft.trim() && !sending
  return <>
    <View style={[s.bar, { backgroundColor: colors.background, borderTopColor: colors.divider }]}>
      <View style={[s.field, { backgroundColor: `${colors.primary}${colors.background === '#0F0F0F' ? '1A' : '14'}` }]}>
        <TextInput
          accessibilityLabel="오늘 한마디" placeholder="오늘 한마디" placeholderTextColor={colors.background === '#0F0F0F' ? colors.primary : colors.primaryDark}
          value={draft} onChangeText={change} multiline maxLength={10000} editable={!sending}
          underlineColorAndroid="transparent" autoCorrect={false} spellCheck={false}
          onContentSizeChange={e => setInputHeight(Math.max(40, Math.min(132, e.nativeEvent.contentSize.height)))}
          style={[s.input, { color: colors.textPrimary, height: inputHeight, textAlignVertical: inputHeight > 40 ? 'top' : 'center' }]}
        />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="한마디 전송" accessibilityState={{ disabled: !enabled }}
          disabled={!enabled} onPress={() => { void send() }} activeOpacity={0.75}
          style={[s.send, { backgroundColor: colors.primary, opacity: enabled ? 1 : 0.6 }]}>
          <Ionicons name="arrow-up" size={22} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
    <LoadingOverlay visible={sending} />
  </>
}
const s = StyleSheet.create({
  bar: { paddingHorizontal: 16, paddingTop: 9, paddingBottom: 14, borderTopWidth: StyleSheet.hairlineWidth },
  field: { flexDirection: 'row', alignItems: 'center', borderRadius: 24, paddingLeft: 15, paddingRight: 5, paddingVertical: 4, gap: 10 },
  input: { flex: 1, fontSize: 15, lineHeight: 22, paddingVertical: 9, includeFontPadding: false },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
