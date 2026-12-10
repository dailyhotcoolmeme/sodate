/** Public context only. Birth details and the private chart never leave the device. */
export type FortunePostContext = { date: string; score: number; title: string }
export function fortunePostHeader(context: FortunePostContext): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(context.date) || !Number.isInteger(context.score) || context.score < 0 || context.score > 100 || !context.title.trim() || /[\r\n<>]/.test(context.title) || context.title.length > 100) throw new Error('연애운 정보를 확인해주세요.')
  return `[오늘의 연애운 · ${context.date} · ${context.score}점]\n${context.title.trim()}\n\n`
}
export function withFortunePost(message: string, context: FortunePostContext): string {
  return fortunePostHeader(context) + message.trim()
}
export function splitFortunePost(content: string): { context: FortunePostContext | null; message: string } {
  const match = /^\[오늘의 연애운 · (\d{4}-\d{2}-\d{2}) · (\d{1,3})점\]\n([^\n<>]{1,100})\n\n([\s\S]+)$/.exec(content)
  if (!match || Number(match[2]) > 100) return { context: null, message: content }
  return { context: { date: match[1], score: Number(match[2]), title: match[3] }, message: match[4] }
}
