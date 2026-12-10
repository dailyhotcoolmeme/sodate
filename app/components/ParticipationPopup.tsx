import React, { useCallback, useEffect, useRef } from 'react'
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import { useColors } from '@/hooks/useColors'
import type { useParticipationGate } from '@/hooks/useParticipationGate'
import AppPopup from './AppPopup'
import AppSpinner from './AppSpinner'

export default function ParticipationPopup({ visible, participation, onClose }: {
  visible: boolean; participation: ReturnType<typeof useParticipationGate>; onClose: () => void
}) {
  const colors = useColors(), router = useRouter()
  const navigateAfterDismiss = useRef(false), opening = useRef(false)
  const closeRef = useRef(onClose); closeRef.current = onClose
  useFocusEffect(useCallback(() => () => { closeRef.current() }, []))
  useEffect(() => { if (visible) opening.current = false }, [visible])
  const finishDismiss = () => {
    if (!navigateAfterDismiss.current) return
    navigateAfterDismiss.current = false
    router.push({ pathname: '/board', params: { compose: 'participation' } })
  }
  useEffect(() => { if (!visible && Platform.OS !== 'ios') finishDismiss() }, [visible])
  const openComposer = () => {
    if (opening.current) return
    opening.current = true; navigateAfterDismiss.current = true; onClose()
  }
  return <AppPopup visible={visible} title="잠시만요" scroll onClose={onClose} onDismiss={finishDismiss}>
    {participation.loading && !participation.status ? <View style={s.pending}><AppSpinner /></View> : <>
      <Text style={[s.info, { color: colors.textPrimary }]}>짧게 한마디만 남겨주세요</Text>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="오늘 한마디 작성" onPress={openComposer}
        style={[s.field, { backgroundColor: `${colors.primary}14` }]}>
        <Ionicons name="happy-outline" size={25} color={colors.primaryDark} />
        <Text style={[s.placeholder, { color: colors.primaryDark }]}>오늘 한마디</Text>
      </TouchableOpacity>
    </>}
    {!!participation.error && <><Text accessibilityRole="alert" style={[s.error, { color: colors.error }]}>{participation.error}</Text>
      <TouchableOpacity style={s.retry} onPress={() => { void participation.refresh() }}><Text style={{ color: colors.primaryDark }}>다시 확인</Text></TouchableOpacity></>}
  </AppPopup>
}
const s = StyleSheet.create({
  info: { fontSize: 13, lineHeight: 20, marginTop: 10, marginBottom: 18 },
  field: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 24, paddingHorizontal: 14, marginBottom: 14 },
  placeholder: { fontSize: 15 }, pending: { alignItems: 'center', padding: 24 }, error: { marginTop: 12, fontSize: 13 }, retry: { alignItems: 'center', padding: 12 },
})
