import { Text } from '@/components/AppTypography'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Animated, Keyboard, PanResponder, Platform, Pressable, ScrollView, StyleSheet, TouchableOpacity, View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native'
import { KeyboardAvoidingView, KeyboardController } from 'react-native-keyboard-controller'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useColors } from '@/hooks/useColors'
import { captureSheetDrag, movedSheetOffset, releaseSheet, sheetGeometry, sheetListMotion, type SheetDetent } from '@/lib/sheetMotion'
import AppSpinner from './AppSpinner'

/** 본문 스크롤·중간 높이·닫기를 한 공통 시트에서 처리한다. */
export default function BottomSheetFrame({ title, onClose, children, footer, headerActions, busy = false, contentStyle,
  backdropLabel = '팝업 바깥 영역 닫기', overlay, avoidKeyboard = true, scroll = false, underlayHidden = false, unifiedListDrag = false,
}: {
  title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; headerActions?: React.ReactNode; busy?: boolean
  contentStyle?: StyleProp<ViewStyle>; backdropLabel?: string; cancelText?: string; overlay?: React.ReactNode; avoidKeyboard?: boolean; scroll?: boolean; underlayHidden?: boolean; unifiedListDrag?: boolean
}) {
  const colors = useColors(), insets = useSafeAreaInsets(), window = useWindowDimensions()
  const [viewport, setViewport] = useState(window.height)
  const [measure, setMeasure] = useState({ header: 0, content: 0, footer: 0 })
  const [detent, setDetent] = useState<SheetDetent>('expanded')
  const [keyboard, setKeyboard] = useState(() => Keyboard.isVisible())
  const [closingUI, setClosingUI] = useState(false)
  const [draggingUI, setDraggingUI] = useState(false)
  const position = useRef(new Animated.Value(0)).current
  const body = useRef<ScrollView>(null)
  const area = useRef<'header' | 'body' | 'footer'>('body')
  const bodyY = useRef(0), start = useRef(0), grantDy = useRef(0), dragging = useRef(false), closing = useRef(false)
  const bodyStartY = useRef(0), capturedDy = useRef(0)
  const frame = useRef<number | null>(null), mounted = useRef(true)
  const geometry = sheetGeometry(viewport, measure.header, measure.content, footer ? measure.footer : 0)
  const ready = measure.header > 0 && measure.content > 0 && (!footer || measure.footer > 0)
  const hasMiddle = ready && geometry.hasMiddle && !keyboard
  const latest = useRef({ onClose, busy, keyboard, geometry, hasMiddle, detent, unifiedListDrag, measure, footer: !!footer })
  latest.current = { onClose, busy, keyboard, geometry, hasMiddle, detent, unifiedListDrag, measure, footer: !!footer }

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboard(true))
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (frame.current !== null) cancelAnimationFrame(frame.current); position.stopAnimation() } }, [])
  useLayoutEffect(() => {
    closing.current = false; dragging.current = false; bodyY.current = 0
    capturedDy.current = 0; bodyStartY.current = 0; setDraggingUI(false)
    setDetent('expanded'); position.setValue(0); body.current?.scrollTo({ y: 0, animated: false })
  }, [title])
  useLayoutEffect(() => {
    if (dragging.current || closing.current) return
    if (!hasMiddle && detent === 'middle') setDetent('expanded')
    position.setValue(hasMiddle && detent === 'middle' ? geometry.expanded - geometry.middle : 0)
  }, [geometry.expanded, geometry.middle, hasMiddle])
  const snap = (target: SheetDetent) => {
    const value = latest.current
    if (value.busy || closing.current) return
    if (target === 'closed') {
      closing.current = true; setClosingUI(true)
      Animated.timing(position, { toValue: value.geometry.expanded, duration: 200, useNativeDriver: false }).start(() => {
        // 닫기로 확정한 동작을 애니메이션의 finished 값으로 취소하지 않는다.
        // 중단된 애니메이션 때문에 닫힘도 터치 복구도 되지 않던 상태를 방지한다.
        if (!mounted.current) { closing.current = false; return }
        if (latest.current.busy) { closing.current = false; setClosingUI(false); position.setValue(0); return }
        value.onClose()
        // 작성 취소 확인이 열려 부모 시트가 유지되면 입력 내용을 그대로 복원한다.
        frame.current = requestAnimationFrame(() => {
          if (mounted.current) { closing.current = false; setClosingUI(false); setDetent('expanded'); position.setValue(0) }
        })
      })
    } else {
      setDetent(target)
      Animated.spring(position, { toValue: target === 'middle' && value.hasMiddle ? value.geometry.expanded - value.geometry.middle : 0,
        damping: 24, stiffness: 240, mass: 1, useNativeDriver: false }).start()
    }
  }
  const snapRef = useRef(snap); snapRef.current = snap
  const moveListAndSheet = (dy: number) => {
    const value = latest.current
    const next = sheetListMotion(start.current, bodyStartY.current, dy,
      { ...value.geometry, hasMiddle: value.hasMiddle }, value.measure.content,
      value.measure.header + (value.footer ? value.measure.footer : 0))
    bodyY.current = next.scrollOffset
    body.current?.scrollTo({ y: next.scrollOffset, animated: false })
    position.setValue(next.sheetOffset)
    return next.sheetOffset - start.current
  }
  const moveListRef = useRef(moveListAndSheet); moveListRef.current = moveListAndSheet
  const shouldCapture = (_: unknown, g: { dx: number; dy: number }) => {
    const value = latest.current
    if (value.unifiedListDrag && area.current === 'body') {
      if (dragging.current || value.busy || Math.abs(g.dy) <= 8 || Math.abs(g.dy) <= Math.abs(g.dx)) return false
      capturedDy.current = g.dy
      return true
    }
    if (dragging.current || !captureSheetDrag(area.current, g.dx, g.dy, bodyY.current, value.busy, value.keyboard)) return false
    // PanResponder가 grant 직전에 dy를 0으로 만든다. 넘겨받기 전 이동을 보존한다.
    // 본문의 기존 스크롤을 맨 위로 돌리는 데 쓴 거리는 시트 이동에서 제외한다.
    capturedDy.current = area.current === 'body' ? Math.max(0, g.dy - bodyStartY.current) : g.dy
    return true
  }
  const captureRef = useRef(shouldCapture); captureRef.current = shouldCapture
  const panConfig = useRef({
    onStartShouldSetPanResponderCapture: () => { area.current = 'body'; capturedDy.current = 0; bodyStartY.current = bodyY.current; return false },
    onMoveShouldSetPanResponderCapture: (_: unknown, g: { dx: number; dy: number }) => captureRef.current(_, g),
    onMoveShouldSetPanResponder: (_: unknown, g: { dx: number; dy: number }) => captureRef.current(_, g),
    onPanResponderGrant: (_: unknown, g: { dy: number }) => {
      dragging.current = true; setDraggingUI(true); grantDy.current = g.dy
      position.stopAnimation(value => {
        start.current = value
        if (latest.current.unifiedListDrag && area.current === 'body') moveListRef.current(capturedDy.current)
        else position.setValue(movedSheetOffset(value, capturedDy.current, 0, latest.current.geometry.expanded))
      })
    },
    onPanResponderMove: (_: unknown, g: { dy: number }) => {
      const dy = capturedDy.current + g.dy - grantDy.current
      if (latest.current.unifiedListDrag && area.current === 'body') moveListRef.current(dy)
      else position.setValue(movedSheetOffset(start.current, dy, 0, latest.current.geometry.expanded))
    },
    onPanResponderRelease: (_: unknown, g: { dy: number; vy: number }) => {
      dragging.current = false; setDraggingUI(false)
      const value = latest.current
      if (value.keyboard) void KeyboardController.dismiss()
      const dy = capturedDy.current + g.dy - grantDy.current
      const sheetDy = value.unifiedListDrag && area.current === 'body' ? moveListRef.current(dy) : dy
      snapRef.current(releaseSheet(value.detent, sheetDy, g.vy, { ...value.geometry, hasMiddle: value.hasMiddle }))
    },
    onPanResponderTerminationRequest: () => false,
    onPanResponderTerminate: () => { dragging.current = false; setDraggingUI(false); snapRef.current(latest.current.detent) },
  }).current
  const pan = useRef(PanResponder.create(panConfig)).current
  // 제목/손잡이는 ScrollView와 별도로 실제 pageY를 받아 손가락을 따라 움직인다.
  // PanResponder의 현재 응답기 capture/move 중복 필터에 의존하지 않는다.
  const headerTouch = useRef({ start: 0, y: 0, time: 0, velocity: 0 })
  const point = (event: any) => ({
    y: event.nativeEvent.pageY ?? event.nativeEvent.changedTouches?.[0]?.pageY ?? headerTouch.current.y,
    time: event.nativeEvent.timestamp ?? event.timeStamp ?? Date.now(),
  })
  const handleHandlers = {
    onStartShouldSetResponderCapture: () => !latest.current.busy && !closing.current,
    onResponderGrant: (event: any) => {
      const p = point(event)
      headerTouch.current = { start: p.y, y: p.y, time: p.time, velocity: 0 }
      area.current = 'header'; capturedDy.current = 0
      panConfig.onPanResponderGrant(event, { dy: 0 })
    },
    onResponderMove: (event: any) => {
      const p = point(event), previous = headerTouch.current
      previous.velocity = (p.y - previous.y) / Math.max(1, p.time - previous.time)
      previous.y = p.y; previous.time = p.time
      panConfig.onPanResponderMove(event, { dy: p.y - previous.start })
    },
    onResponderRelease: (event: any) => {
      const p = point(event), previous = headerTouch.current
      panConfig.onPanResponderRelease(event, { dy: p.y - previous.start, vy: p.time - previous.time > 100 ? 0 : previous.velocity })
    },
    onResponderTerminationRequest: () => false,
    onResponderTerminate: () => panConfig.onPanResponderTerminate(),
  }
  const close = () => { if (!busy && !closing.current) onClose() }
  const middleOffset = geometry.expanded - geometry.middle
  const sheetHeight = hasMiddle ? position.interpolate({ inputRange: [0, middleOffset, geometry.expanded], outputRange: [geometry.expanded, geometry.middle, geometry.middle], extrapolate: 'clamp' }) : undefined
  const translation = hasMiddle ? position.interpolate({ inputRange: [0, middleOffset, geometry.expanded], outputRange: [0, 0, geometry.middle], extrapolate: 'clamp' }) : position
  // 화면 차단 영역은 키보드 높이에 따라 줄어들면 안 된다. 특히 작성 직후 확인창은
  // 키보드 닫힘과 겹치므로, 시트만 피하고 배경/터치 차단은 모달 전체에 유지한다.
  return <View testID="sheet-overlay" style={s.overlay}
    accessibilityViewIsModal onAccessibilityEscape={close}>
    <Pressable accessibilityRole="button" accessibilityLabel={backdropLabel} style={StyleSheet.absoluteFill} onPress={close} disabled={busy || closingUI} />
    <KeyboardAvoidingView testID="sheet-keyboard-frame" enabled={avoidKeyboard && (Platform.OS !== 'android' || keyboard)} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.keyboardFrame}
    onLayout={e => { if (e.nativeEvent.layout.height > 0) setViewport(e.nativeEvent.layout.height) }}
    pointerEvents="box-none">
    <Animated.View {...pan.panHandlers} testID="bottom-sheet" pointerEvents={underlayHidden || closingUI ? 'none' : 'auto'}
      accessibilityElementsHidden={underlayHidden} importantForAccessibility={underlayHidden ? 'no-hide-descendants' : 'auto'}
      style={[s.sheet, { backgroundColor: colors.surface, maxHeight: viewport * 0.85, height: sheetHeight, transform: [{ translateY: translation }] }]}>
      <View testID="sheet-header" onLayout={e => { const height = e.nativeEvent.layout.height; setMeasure(m => m.header === height ? m : ({ ...m, header: height })) }} onTouchStart={() => { area.current = 'header' }}>
        <View {...handleHandlers} style={s.handleArea} accessible accessibilityRole="adjustable" accessibilityLabel="팝업 높이 조절"
          accessibilityValue={{ text: hasMiddle && detent === 'middle' ? '중간 높이' : '펼침' }}
          accessibilityActions={[{ name: 'increment', label: '펼치기' }, { name: 'decrement', label: '아래로 내리기' }, { name: 'escape', label: '닫기' }]}
          onAccessibilityAction={e => {
            if (e.nativeEvent.actionName === 'increment') snap('expanded')
            else if (e.nativeEvent.actionName === 'decrement') snap(hasMiddle && detent === 'expanded' ? 'middle' : 'closed')
            else if (e.nativeEvent.actionName === 'escape') close()
          }}><View style={[s.handle, { backgroundColor: colors.border }]} /></View>
        <View style={[s.header, { borderBottomColor: colors.divider }]}>
          <View {...handleHandlers} testID="sheet-title-drag" style={s.titleDrag}>
            <Text accessibilityRole="header" style={[s.title, { color: colors.textPrimary }]}>{title}</Text>
          </View>
          {headerActions}
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="닫기" onPress={close} disabled={busy || closingUI} style={s.closeButton} hitSlop={4}>
            <Text style={[s.cancel, { color: colors.textSecondary }]}>닫기</Text>
          </TouchableOpacity>
        </View>
      </View>
      <ScrollView ref={body} testID="sheet-scroll" style={{ flexShrink: 1 }} contentContainerStyle={[s.content, contentStyle, !footer && { paddingBottom: insets.bottom + 12 }]}
        disableScrollViewPanResponder
        scrollEnabled={!unifiedListDrag && !draggingUI && (scroll || hasMiddle || measure.content > viewport * 0.85 - measure.header - measure.footer)}
        onTouchStart={() => { area.current = 'body' }} onScroll={e => { if (!unifiedListDrag || !dragging.current) bodyY.current = Math.max(0, e.nativeEvent.contentOffset.y) }} scrollEventThrottle={16}
        onContentSizeChange={(_, content) => setMeasure(m => m.content === content ? m : ({ ...m, content }))}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>{children}</ScrollView>
      {!!footer && <View testID="sheet-footer" onTouchStart={() => { area.current = 'footer' }}
        onLayout={e => { const height = e.nativeEvent.layout.height; setMeasure(m => m.footer === height ? m : ({ ...m, footer: height })) }}
        style={[s.footer, { borderTopColor: colors.divider, paddingBottom: insets.bottom + 12 }]}>{footer}</View>}
    </Animated.View>
    </KeyboardAvoidingView>
    {busy && <View style={s.busy} accessibilityLabel="처리 중"><AppSpinner size={48} /></View>}
    {overlay}
  </View>
}
const s = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  keyboardFrame: { flex: 1, justifyContent: 'flex-end' },
  sheet: { width: '100%', borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden', flexShrink: 1 },
  handleArea: { alignItems: 'center', paddingTop: 10, paddingBottom: 4, minHeight: 22 },
  handle: { width: 36, height: 4, borderRadius: 2 },
  header: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 6, borderBottomWidth: 1, gap: 16 },
  titleDrag: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', minHeight: 40 },
  title: { flexShrink: 1, fontSize: 17, fontWeight: '700' }, cancel: { fontSize: 14, fontWeight: '500' }, closeButton: { minWidth: 44, minHeight: 40, alignItems: 'flex-end', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 0 },
  footer: { flexShrink: 0, paddingHorizontal: 20, paddingTop: 12, borderTopWidth: 1 },
  busy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center' },
})
