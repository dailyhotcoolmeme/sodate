import React from 'react'
import { Modal, Pressable, StyleSheet, View, type ModalProps, type StyleProp, type ViewStyle } from 'react-native'
import { useColors } from '@/hooks/useColors'
import AppSpinner from './AppSpinner'

/** 기존 MY·제휴 안내 중앙 팝업의 틀. 화면마다 새 팝업 스타일을 만들지 않는다. */
export default function AppPopup({ visible, onClose, onDismiss, children, cardStyle, busy = false,
  backdropLabel = '팝업 바깥 영역 닫기', animationType = 'fade',
}: {
  visible: boolean; onClose: () => void; onDismiss?: () => void; children: React.ReactNode
  cardStyle?: StyleProp<ViewStyle>; busy?: boolean; backdropLabel?: string; animationType?: ModalProps['animationType']
}) {
  const colors = useColors()
  const close = () => { if (!busy) onClose() }
  return <Modal visible={visible} transparent animationType={animationType} statusBarTranslucent
    onRequestClose={close} onDismiss={onDismiss}>
    <View style={s.overlay} accessibilityViewIsModal onAccessibilityEscape={close}>
      <Pressable accessibilityRole="button" accessibilityLabel={backdropLabel} style={StyleSheet.absoluteFill} onPress={close} disabled={busy} />
      <View style={[s.card, { backgroundColor: colors.surface }, cardStyle]}>{children}</View>
      {busy && <View style={s.busy} accessibilityLabel="처리 중"><AppSpinner size={48} /></View>}
    </View>
  </Modal>
}

const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 360, borderRadius: 16, backgroundColor: 'transparent' },
  busy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
})
