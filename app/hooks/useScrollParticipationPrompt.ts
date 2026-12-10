import { useCallback, useEffect, useRef, useState } from 'react'

/** Open only for an intentional forward gesture at the free-feed boundary. */
export function useScrollParticipationPrompt(enabled: boolean, contextKey: string) {
  const [visible, setVisible] = useState(false)
  const shown = useRef(false), allowed = useRef(enabled)
  allowed.current = enabled
  const metrics = useRef({ offset: 0, height: 0, content: 0 })
  const gesture = useRef<{ pageY: number; offset: number; forward: boolean } | null>(null)
  const open = useCallback(() => {
    if (!allowed.current || shown.current) return
    shown.current = true; gesture.current = null; setVisible(true)
  }, [])
  const dismiss = useCallback(() => { shown.current = false; gesture.current = null; setVisible(false) }, [])
  useEffect(() => { dismiss() }, [enabled, contextKey, dismiss])
  const atEnd = () => metrics.current.height > 0 && metrics.current.offset + metrics.current.height >= metrics.current.content - 20
  const attempt = () => { if (gesture.current?.forward && atEnd()) open() }
  const read = (event: any) => {
    const e = event.nativeEvent
    if (e.contentOffset) metrics.current.offset = e.contentOffset.y
    if (e.layoutMeasurement) metrics.current.height = e.layoutMeasurement.height
    if (e.contentSize) metrics.current.content = e.contentSize.height
  }
  return {
    visible, open, dismiss,
    onLayout: (height: number) => { metrics.current.height = height },
    onContentSizeChange: (height: number) => { metrics.current.content = height },
    onTouchStart: (event: any) => { gesture.current = { pageY: event.nativeEvent.pageY, offset: metrics.current.offset, forward: false } },
    onTouchMove: (event: any) => {
      const g = gesture.current
      if (!g) return
      const delta = g.pageY - event.nativeEvent.pageY
      if (delta > 18) g.forward = true
      else if (delta < -6) g.forward = false
      attempt()
    },
    onScrollBeginDrag: (event: any) => {
      read(event)
      if (!gesture.current) gesture.current = { pageY: NaN, offset: metrics.current.offset, forward: false }
    },
    onScroll: (event: any) => {
      read(event)
      const g = gesture.current
      if (g && metrics.current.offset > g.offset + 6) g.forward = true
      else if (g && metrics.current.offset < g.offset - 6) g.forward = false
      attempt()
    },
    onScrollEndDrag: (event: any) => { read(event); if (gesture.current && event.nativeEvent.velocity?.y > 0.1) gesture.current.forward = true; attempt() },
    onMomentumScrollEnd: () => { attempt(); gesture.current = null },
    onEndReached: attempt,
  }
}
