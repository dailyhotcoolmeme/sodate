import { EMOJI_OPTIONS, insertEmojiAtSelection } from '../components/EmojiPicker'
jest.mock('@/hooks/useColors', () => ({ useColors: () => ({}) }))
it('offers more than 100 distinct native emoji choices', () => {
  expect(EMOJI_OPTIONS.length).toBeGreaterThan(100)
  expect(new Set(EMOJI_OPTIONS).size).toBe(EMOJI_OPTIONS.length)
})
it('inserts at the cursor and replaces a selection without losing Korean text or line breaks', () => {
  expect(insertEmojiAtSelection('안녕\n친구', { start: 3, end: 3 }, '😊')).toEqual({ text: '안녕\n😊친구', selection: { start: 5, end: 5 }, inserted: true })
  expect(insertEmojiAtSelection('오늘은 피곤해', { start: 4, end: 7 }, '🥱').text).toBe('오늘은 🥱')
  expect(insertEmojiAtSelection('안녕', null, '👋').text).toBe('안녕👋')
})
it('never cuts a surrogate pair when a supplied cursor or selection is inside an emoji', () => {
  expect(insertEmojiAtSelection('A😊B', { start: 2, end: 2 }, '👍').text).toBe('A👍😊B')
  expect(insertEmojiAtSelection('A😊B', { start: 2, end: 3 }, '❤️').text).toBe('A❤️B')
  expect(insertEmojiAtSelection('A😊B', { start: 1, end: 2 }, '🐹').text).toBe('A🐹B')
})
it('rejects a whole emoji that does not fit and permits full-length selected text to be replaced', () => {
  const text = '가'.repeat(9999)
  expect(insertEmojiAtSelection(text, null, '😊')).toEqual({ text, selection: { start: 9999, end: 9999 }, inserted: false })
  expect(insertEmojiAtSelection(text, { start: 9998, end: 9999 }, '😊').text.length).toBe(10000)
  expect(insertEmojiAtSelection('가'.repeat(9998), null, '❤️').inserted).toBe(true)
  expect(insertEmojiAtSelection('가'.repeat(9999), null, '❤️').inserted).toBe(false)
})
