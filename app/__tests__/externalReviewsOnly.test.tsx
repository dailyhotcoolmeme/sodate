import React from 'react'
import { render, fireEvent } from '@testing-library/react-native'
import ReviewSection from '@/components/ReviewSection'
import { openOutlink } from '@/lib/outlink'
import type { ReviewRow } from '@/lib/supabase'

jest.mock('@/lib/outlink', () => ({ openOutlink: jest.fn() }))

function review(source: string, id: string, content: string) {
  return { id, source, content, author_name: null, published_at: '2026-12-01', created_at: '2026-12-01', source_url: `https://example.com/${id}`, thumbnail_url: null } as ReviewRow
}
it('shows only external source tabs and links, even when user reviews are supplied', () => {
  const screen = render(<ReviewSection reviews={[
    review('user', 'private-user', '앱 직접 작성 후기'),
    review('naver_blog', 'blog', '블로그 외부 후기'),
    review('instagram', 'instagram', '인스타 외부 후기'),
  ]} />)
  expect(screen.queryByText('앱 직접 작성 후기')).toBeNull()
  expect(screen.queryByText(new RegExp(String.fromCodePoint(0xbaa8, 0xc787) + '\\('))).toBeNull()
  expect(screen.queryByText('삭제')).toBeNull()
  expect(screen.queryByText('신고')).toBeNull()
  expect(screen.getByText('블로그 외부 후기')).toBeTruthy()
  fireEvent.press(screen.getByText('블로그 외부 후기'))
  expect(openOutlink).toHaveBeenCalledWith('https://example.com/blog')
  fireEvent.press(screen.getByText('인스타(1)'))
  expect(screen.getByText('인스타 외부 후기')).toBeTruthy()
})
it('shows an external-review empty state instead of user reviews or a writing invitation', () => {
  const screen = render(<ReviewSection reviews={[review('user', 'user', '직접 작성 내용')]} />)
  expect(screen.getByText('등록된 외부 후기가 없습니다')).toBeTruthy()
  expect(screen.queryByText('직접 작성 내용')).toBeNull()
  expect(screen.queryByText(/첫 후기|후기 작성|삭제|신고/)).toBeNull()
})
