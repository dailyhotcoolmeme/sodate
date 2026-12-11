import { Text } from '@/components/AppTypography'
import React, { useEffect, useRef, useState } from 'react'
import { Modal, Platform, StyleSheet, TouchableOpacity, View } from 'react-native'
import { useColors } from '@/hooks/useColors'
import { finishAppAlert, registerAlertHost, useAppAlertStore } from '@/lib/appAlert'
import BottomSheetFrame from './BottomSheetFrame'
import { useUpdateHold } from '@/hooks/useUpdateHold'

/** 폼 위 확인창은 그 폼의 모달 안에 표시한다. iOS 모달 중첩으로 사라지는 문제를 피한다. */
export default function AppDialogHost({ host = 'root', inline = false, active = true }: { host?: string; inline?: boolean; active?: boolean }) {
  const colors = useColors()
  const current = useAppAlertStore(s => s.current)
  const rootBlockers = useAppAlertStore(s => s.rootBlockers)
  const dismissId = useAppAlertStore(s => s.dismissId)
  const request = current?.host === host ? current : null
  useUpdateHold(!!request)
  const [visible, setVisible] = useState(false)
  const pending = useRef<(() => void) | null>(null)
  const closing = useRef(false)
  useEffect(() => active ? registerAlertHost(host) : undefined, [active, host])
  useEffect(() => { if (request) { closing.current = false; setVisible(inline || rootBlockers === 0) } }, [request?.id, rootBlockers])
  const finish = () => { const next = pending.current; pending.current = null; next?.() }
  const close = (action?: () => void) => {
    if (!request || closing.current) return
    closing.current = true
    pending.current = () => { finishAppAlert(request.id); action?.() }
    setVisible(false)
  }
  const cancel = () => close(() => {
    request?.buttons.find(b => b.style === 'cancel')?.onPress?.()
    request?.options?.onDismiss?.()
  })
  useEffect(() => { if (!visible && (inline || Platform.OS !== 'ios')) finish() }, [visible])
  useEffect(() => { if (request && dismissId) cancel() }, [dismissId])
  if (!request) return null
  const actions = request.buttons.filter(b => b.style !== 'cancel')
  const frame = <BottomSheetFrame scroll avoidKeyboard={!inline} title={request.title || '알림'} onClose={cancel}
    cancelText="닫기"
    footer={actions.length ? <View style={s.actions}>{actions.map((button, index) => <TouchableOpacity key={index} accessibilityRole="button"
      onPress={() => close(button.onPress)} style={button.variant === 'link' ? s.link : [s.button, { backgroundColor: button.style === 'destructive' ? colors.error : colors.primary }]}>
      <Text style={button.variant === 'link' ? [s.linkText, { color: colors.textSecondary }] : s.buttonText}>{button.text || '확인'}</Text>
    </TouchableOpacity>)}</View> : undefined}>
    {!!request.message && <Text style={[s.message, { color: colors.textSecondary }]}>{request.message}</Text>}
  </BottomSheetFrame>
  if (inline) return visible ? <View style={StyleSheet.absoluteFill} pointerEvents="auto">{frame}</View> : null
  return <Modal visible={visible} transparent presentationStyle="overFullScreen" animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={cancel} onDismiss={finish}>{frame}</Modal>
}
const s = StyleSheet.create({
  message: { fontSize: 13, lineHeight: 20 }, actions: { gap: 8 },
  button: { minHeight: 50, borderRadius: 14, paddingVertical: 15, alignItems: 'center', justifyContent: 'center' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  link: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingVertical: 8 },
  linkText: { fontSize: 14, textDecorationLine: 'underline' },
})
