import React from 'react'
import { render } from '@testing-library/react-native'
import { fortunePostHeader, splitFortunePost, withFortunePost } from '../lib/fortunePost'
import { normalizeEditorHtml } from '../lib/richText'
import PostHtmlView from '../components/PostHtmlView'
jest.mock('../components/BoardRichEditor', () => ({ RICH_EDITOR_AVAILABLE: false }))
const context = { date: '2026-12-10', score: 82, title: '먼저 인사해도 좋은 날' }
it('stores only date, score and headline through the existing content field, surviving normalization and edits', () => {
  const privateCard = { ...context, birthday: '1996-05-21', gender: 'female', region: '서울', basis: 'private chart' }
  const saved = normalizeEditorHtml(withFortunePost('😊\n먼저 인사해볼까', privateCard))
  expect(splitFortunePost(saved)).toEqual({ context, message: '😊\n먼저 인사해볼까' })
  for (const value of ['1996-05-21', 'female', '서울', 'private chart']) expect(saved).not.toContain(value)
  const edited = withFortunePost('<p>수정한 글</p>', splitFortunePost(saved).context!)
  expect(splitFortunePost(edited)).toEqual({ context, message: '<p>수정한 글</p>' })
  expect(fortunePostHeader(context).length + (10000 - fortunePostHeader(context).length)).toBe(10000)
})
it('leaves ordinary posts and malformed context intact', () => {
  for (const value of ['평범한 글', '오늘의 연애운 82점', '[오늘의 연애운 · 2026-12-10 · 999점]\n제목\n\n글']) expect(splitFortunePost(value)).toEqual({ context: null, message: value })
  expect(() => fortunePostHeader({ ...context, title: '<script>' })).toThrow()
})
it('renders a small context label and unchanged multiline message in the shared feed/detail renderer', () => {
  const colors = { textPrimary: '#111', textSecondary: '#777', background: '#fff', primary: '#EA6491', border: '#eee' }
  const screen = render(<PostHtmlView content={withFortunePost('첫 줄\n둘째 줄', context)} textStyle={{ fontSize: 15 }} colors={colors} />)
  expect(screen.getByText('오늘의 연애운 82점 · 먼저 인사해도 좋은 날').props.style.fontSize).toBe(12)
  expect(screen.getByText('첫 줄\n둘째 줄')).toBeTruthy()
})
