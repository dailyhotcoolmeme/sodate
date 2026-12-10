export type SheetDetent = 'expanded' | 'middle' | 'closed'
export type SheetGeometry = { expanded: number; middle: number; hasMiddle: boolean }
export function sheetGeometry(viewport: number, header: number, content: number, footer: number): SheetGeometry {
  const expanded = Math.min(viewport * 0.85, header + content + footer)
  const middle = Math.min(expanded, Math.max(viewport * 0.5, header + footer + Math.min(content, 72)))
  return { expanded, middle, hasMiddle: expanded > viewport * 0.6 && expanded - middle >= 64 }
}
export function captureSheetDrag(area: 'header' | 'body' | 'footer', dx: number, dy: number, scrollY: number, busy: boolean, keyboard: boolean): boolean {
  if (busy || Math.abs(dy) <= 8 || Math.abs(dy) <= Math.abs(dx)) return false
  if (area === 'header') return true
  return area === 'body' && !keyboard && dy > 0 && scrollY <= 1
}
export function releaseSheet(current: SheetDetent, dy: number, velocity: number, geometry: SheetGeometry): SheetDetent {
  const threshold = Math.max(24, Math.min(56, geometry.expanded * 0.12))
  const direction = Math.abs(dy) >= threshold || (Math.abs(dy) >= 12 && Math.abs(velocity) >= 0.8) ? Math.sign(dy) : 0
  if (direction > 0) return current === 'expanded' && geometry.hasMiddle ? 'middle' : 'closed'
  if (direction < 0) return 'expanded'
  return current
}
export function movedSheetOffset(start: number, dy: number, grantDy: number, expanded: number): number {
  return Math.max(0, Math.min(expanded, start + dy - grantDy))
}
