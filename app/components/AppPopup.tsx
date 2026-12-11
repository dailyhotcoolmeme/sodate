import React, { useState } from 'react'
import { useUpdateHold } from '@/hooks/useUpdateHold'
import { Modal, type ModalProps, type StyleProp, type ViewStyle } from 'react-native'
import { dismissAppAlert, useAppAlertStore } from '@/lib/appAlert'
import AppDialogHost from './AppDialogHost'
import BottomSheetFrame from './BottomSheetFrame'
let nextPopup = 0
/** ReportSheet와 같은 공용 하단 팝업. OS 권한창·전체 화면 보기와 구분한다. */
export default function AppPopup({ visible, onClose, onDismiss, children, cardStyle, busy = false,
  backdropLabel = '팝업 바깥 영역 닫기', animationType = 'none', title = '알림', footer, headerActions, onShow, cancelText = '닫기', scroll = false, unifiedListDrag = false,
}: {
  visible: boolean; onClose: () => void; onDismiss?: () => void; children: React.ReactNode
  cardStyle?: StyleProp<ViewStyle>; busy?: boolean; backdropLabel?: string; animationType?: ModalProps['animationType']
  title?: string; footer?: React.ReactNode; headerActions?: React.ReactNode; onShow?: ModalProps['onShow']; cancelText?: string; scroll?: boolean; unifiedListDrag?: boolean
}) {
  useUpdateHold(visible)
  const [host] = useState(() => `popup-${++nextPopup}`)
  const underlayHidden = useAppAlertStore(s => s.current?.host === host)
  const close = () => { if (!dismissAppAlert(host) && !busy) onClose() }
  return <Modal visible={visible} transparent presentationStyle="overFullScreen" animationType={animationType} statusBarTranslucent navigationBarTranslucent onRequestClose={close} onDismiss={onDismiss} onShow={onShow}>
    {visible && <BottomSheetFrame headerActions={headerActions} title={title} onClose={close} busy={busy} contentStyle={cardStyle} backdropLabel={backdropLabel}
      underlayHidden={underlayHidden} cancelText={cancelText} scroll={scroll} unifiedListDrag={unifiedListDrag} footer={footer} overlay={<AppDialogHost host={host} inline active={visible} />}>{children}</BottomSheetFrame>}
  </Modal>
}
