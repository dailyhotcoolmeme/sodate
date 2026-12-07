import { threadTitle, threadPlainText, legacyThreadTitle, relativeThreadTime } from '../lib/threadPresentation'

describe('thread presentation preserves existing posts', () => {
  it('keeps legacy titles and suppresses only the derived duplicate title', () => {
    expect(legacyThreadTitle('소개팅 후기', '대화가 잘 이어졌어요')).toBe('소개팅 후기')
    expect(legacyThreadTitle('첫 줄', '<p>첫 줄</p><p>둘째 줄</p>')).toBe('')
  })
  it('decodes old editor text, preserves paragraphs and derives the required legacy title', () => {
    expect(threadPlainText('<p>&#47564;&#45224;</p><p>두 번째 &amp; 이야기</p>')).toBe('만남\n두 번째 & 이야기')
    expect(threadTitle('<p>첫 이야기</p><p>다음 이야기</p>')).toBe('첫 이야기')
    expect(threadTitle('가'.repeat(100))).toHaveLength(60)
    expect(threadTitle('🙂'.repeat(100))).toHaveLength(60)
  })
  it('does not treat encoded angle brackets as HTML', () => {
    expect(threadPlainText('<p>&lt;b&gt;그대로&lt;/b&gt;</p>')).toBe('<b>그대로</b>')
  })
  it('uses relative dates without negative time labels', () => {
    const now = Date.parse('2026-12-07T09:00:00Z')
    expect(relativeThreadTime('2026-12-07T08:58:00Z', now)).toBe('2분 전')
    expect(relativeThreadTime('2026-12-05T09:00:00Z', now)).toBe('2일 전')
    expect(relativeThreadTime('2026-12-07T09:01:00Z', now)).toBe('방금')
  })
})
