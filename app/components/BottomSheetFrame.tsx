import React, { useRef } from 'react'
import { Animated, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '@/hooks/useColors'
import AppSpinner from './AppSpinner'

/** 기존 ReportSheet의 배경·핸들·헤더·하단 여백을 모든 팝업에서 공유한다. */
export default function BottomSheetFrame({ title, onClose, children, footer, busy = false, contentStyle,
  backdropLabel = '팝업 바깥 영역 닫기', cancelText = '취소', overlay, avoidKeyboard = true, scroll = false,
}: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; busy?: boolean
  contentStyle?: StyleProp<ViewStyle>; backdropLabel?: string; cancelText?: string; overlay?: React.ReactNode; avoidKeyboard?: boolean; scroll?: boolean
}) {
  const colors = useColors(), insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const drag = useRef(new Animated.Value(0)).current
  const closeRef = useRef(onClose); closeRef.current = onClose
  const busyRef = useRef(busy); busyRef.current = busy
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => !busyRef.current && Math.abs(g.dy) > 5,
    onPanResponderMove: (_, g) => drag.setValue(Math.max(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (!busyRef.current && (g.dy > 80 || g.vy > 0.8)) closeRef.current()
      Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start()
    },
  })).current
  const close = () => { if (!busy) onClose() }
  return <KeyboardAvoidingView enabled={avoidKeyboard} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.overlay}
    accessibilityViewIsModal onAccessibilityEscape={close}>
    <Pressable accessibilityRole="button" accessibilityLabel={backdropLabel} style={StyleSheet.absoluteFill} onPress={close} disabled={busy} />
    <Animated.View style={[s.sheet, { backgroundColor: colors.surface, maxHeight: height * 0.85, transform: [{ translateY: drag }] }]}>
      <View {...pan.panHandlers}>
        <View style={s.handleArea}><View style={[s.handle, { backgroundColor: colors.border }]} /></View>
        <View style={[s.header, { borderBottomColor: colors.divider }]}>
          <Text accessibilityRole="header" style={[s.title, { color: colors.textPrimary }]}>{title}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={cancelText} onPress={close} disabled={busy} hitSlop={8}>
            <Text style={[s.cancel, { color: colors.textSecondary }]}>{cancelText}</Text>
          </TouchableOpacity>
        </View>
      </View>
      {scroll ? <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={[s.content, contentStyle, !footer && { paddingBottom: insets.bottom + 12 }]}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>{children}</ScrollView>
        : <View style={[s.content, contentStyle, !footer && { paddingBottom: insets.bottom + 12 }]}>{children}</View>}
      {!!footer && <View style={[s.footer, { borderTopColor: colors.divider, paddingBottom: insets.bottom + 12 }]}>{footer}</View>}
    </Animated.View>
    {busy && <View style={s.busy} accessibilityLabel="처리 중"><AppSpinner size={48} /></View>}
    {overlay}
  </KeyboardAvoidingView>
}
const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  sheet: { width: '100%', borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden', flexShrink: 1 },
  handleArea: { alignItems: 'center', paddingTop: 10, paddingBottom: 4 },
  handle: { width: 36, height: 4, borderRadius: 2 },
  header: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, gap: 16 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: '700' }, cancel: { fontSize: 14, fontWeight: '500' },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 12, gap: 10, flexShrink: 1 },
  footer: { flexShrink: 0, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1 },
  busy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
})
