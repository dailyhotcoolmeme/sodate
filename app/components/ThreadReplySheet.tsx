import React, { useEffect, useRef, useState } from 'react'
import { Modal, View, Text, TextInput, TouchableOpacity, ScrollView, Alert, StyleSheet, Platform } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useColors } from '@/hooks/useColors'
import { ensureNickname } from '@/lib/reviewIdentity'
import { createComment } from '@/lib/board'
import { threadPlainText } from '@/lib/threadPresentation'
import LoadingOverlay from './LoadingOverlay'
import type { BoardPostWithTag } from '@/hooks/useBoard'

export default function ThreadReplySheet({ post, onClose, onSent, parentId = null, isSecret = false }: { post: BoardPostWithTag; parentId?: string | null; isSecret?: boolean; onClose: () => void; onSent: () => void }) {
  const colors = useColors(), insets = useSafeAreaInsets()
  const input = useRef<TextInput>(null)
  const [nickname, setNickname] = useState(''), [draft, setDraft] = useState(''), [sending, setSending] = useState(false)
  const sendingRef = useRef(false)
  useEffect(() => { let alive = true; ensureNickname().then(n => { if (alive) setNickname(n) }); return () => { alive = false } }, [])
  const close = () => {
    if (sendingRef.current) return
    if (!draft.trim()) { onClose(); return }
    Alert.alert('답글 작성을 취소할까요?', '작성 중인 내용은 저장되지 않습니다.', [{ text: '계속 쓰기', style: 'cancel' }, { text: '나가기', style: 'destructive', onPress: onClose }])
  }
  const send = async () => {
    const content = draft.trim()
    if (!content || nickname.length < 2 || sendingRef.current) return
    sendingRef.current = true; setSending(true)
    try {
      const result = await createComment({ postId: post.id, parentId, nickname, content, isSecret })
      if ('error' in result) { Alert.alert('알림', result.error); return }
      onSent()
    } catch { Alert.alert('알림', '답글을 등록하지 못했어요. 연결을 확인하고 다시 시도해주세요.') }
    finally { sendingRef.current = false; setSending(false) }
  }
  return <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={close} onShow={() => input.current?.focus()}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.backdrop}>
      <TouchableOpacity style={s.dismiss} onPress={close} accessibilityLabel="답글 닫기" />
      <View style={[s.sheet, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={[s.header, { borderBottomColor: colors.divider }]}>
          <TouchableOpacity onPress={close} accessibilityLabel="취소"><Text style={{ color: colors.textSecondary }}>취소</Text></TouchableOpacity>
          <Text style={{ color: colors.textPrimary, fontWeight: '700', fontSize: 16 }}>답글</Text><View style={{ width: 28 }} />
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ padding: 18 }}>
          <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{post.nickname}</Text>
          <Text style={{ color: colors.textSecondary, lineHeight: 22, marginTop: 5 }} numberOfLines={3}>{threadPlainText(post.content)}</Text>
          <View style={[s.reply, { borderLeftColor: colors.divider }]}>
            <Text style={{ color: colors.textPrimary, fontWeight: '700' }}>{nickname}</Text>
            <Text style={{ color: colors.textTertiary, fontSize: 12, marginTop: 3 }}>{post.nickname}님에게 답글</Text>
            <TextInput ref={input} multiline maxLength={2000} value={draft} onChangeText={setDraft} editable={!sending} placeholder="답글 남기기" placeholderTextColor={colors.textTertiary} style={[s.input, { color: colors.textPrimary }]} accessibilityLabel="답글 내용" />
          </View>
        </ScrollView>
        <View style={s.footer}>
          <Text style={{ color: colors.textTertiary, fontSize: 12 }}>{isSecret ? '비밀 답글' : '공개 답글'}</Text>
          <TouchableOpacity accessibilityLabel="답글 게시" disabled={!draft.trim() || nickname.length < 2 || sending} onPress={send} style={[s.send, { backgroundColor: colors.primary, opacity: draft.trim() && nickname.length >= 2 ? 1 : 0.4 }]}><Ionicons name="arrow-up" size={20} color="#fff" /></TouchableOpacity>
        </View>
        <LoadingOverlay visible={sending} />
      </View>
    </KeyboardAvoidingView>
  </Modal>
}
const s = StyleSheet.create({ backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' }, dismiss: { flex: 1, minHeight: 40 }, sheet: { maxHeight: '88%', minHeight: 330, borderTopLeftRadius: 20, borderTopRightRadius: 20 }, header: { padding: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth }, reply: { marginTop: 16, marginLeft: 4, borderLeftWidth: 2, paddingLeft: 14 }, input: { fontSize: 15, lineHeight: 22, minHeight: 100, maxHeight: 240, textAlignVertical: 'top', paddingTop: 10 }, footer: { paddingHorizontal: 18, paddingTop: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, send: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' } })
