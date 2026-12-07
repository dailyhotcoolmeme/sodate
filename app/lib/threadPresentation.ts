import { normalizeEditorHtml } from './richText'

/** Existing title-based posts remain readable; new threads derive the required legacy title. */
export function threadPlainText(content: string): string {
  return normalizeEditorHtml(content ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim()
}

export function threadTitle(content: string): string {
  const line = threadPlainText(content).split('\n').find((s) => s.trim())?.trim() || '첨부한 이야기'
  let title = ''
  for (const character of line) {
    if (title.length + character.length > 60) break
    title += character
  }
  return title
}

export function legacyThreadTitle(title: string, content: string): string {
  return title.trim() === threadTitle(content) ? '' : title
}

export function relativeThreadTime(iso: string, now = Date.now()): string {
  const elapsed = Math.max(0, now - new Date(iso).getTime())
  if (!Number.isFinite(elapsed)) return ''
  if (elapsed < 60_000) return '방금'
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}분 전`
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}시간 전`
  return `${Math.floor(elapsed / 86_400_000)}일 전`
}
