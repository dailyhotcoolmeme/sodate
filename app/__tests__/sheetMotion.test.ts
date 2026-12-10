import { captureSheetDrag, movedSheetOffset, releaseSheet, sheetGeometry } from '../lib/sheetMotion'
const tall = sheetGeometry(800, 70, 650, 90)
const short = sheetGeometry(800, 70, 110, 0)
it('offers a usable middle height only for a genuinely tall sheet', () => {
  expect(tall).toEqual({ expanded: 680, middle: 400, hasMiddle: true })
  expect(short.hasMiddle).toBe(false)
  expect(sheetGeometry(300, 80, 500, 100).hasMiddle).toBe(false)
})
it('moves a tall sheet down one detent per gesture even on a fast fling', () => {
  expect(releaseSheet('expanded', 500, 3, tall)).toBe('middle')
  expect(releaseSheet('middle', 150, 1, tall)).toBe('closed')
  expect(releaseSheet('middle', -150, -1, tall)).toBe('expanded')
})
it('closes a short sheet directly and springs back after a small accidental move', () => {
  expect(releaseSheet('expanded', 90, 0.3, short)).toBe('closed')
  expect(releaseSheet('expanded', 10, 0.1, tall)).toBe('expanded')
  expect(releaseSheet('middle', 10, 0.1, tall)).toBe('middle')
})
it('lets the list scroll until it reaches the top and does not steal horizontal or footer input', () => {
  expect(captureSheetDrag('body', 0, 90, 25, false, false)).toBe(false)
  expect(captureSheetDrag('body', 0, 90, 0, false, false)).toBe(true)
  expect(captureSheetDrag('body', 100, 10, 0, false, false)).toBe(false)
  expect(captureSheetDrag('footer', 0, 90, 0, false, false)).toBe(false)
  expect(captureSheetDrag('body', 0, 90, 0, false, true)).toBe(false)
  expect(captureSheetDrag('header', 0, -90, 200, false, false)).toBe(true)
  expect(captureSheetDrag('header', 0, 90, 0, true, false)).toBe(false)
})
it('does not jump when a downward list gesture is handed over at the top', () => {
  expect(movedSheetOffset(0, 230, 200, 680)).toBe(30)
  expect(movedSheetOffset(280, 20, 200, 680)).toBe(100)
  expect(movedSheetOffset(0, -100, 0, 680)).toBe(0)
})
