// DB의 종료 시각은 미포함이다. 마지막 1밀리초까지 포함하도록 다음 날 자정을 쓴다.
export function kstRange(from: string, to: string) {
  const end = new Date(to + 'T00:00:00+09:00')
  end.setUTCDate(end.getUTCDate() + 1)
  return { p_from: from + 'T00:00:00+09:00', p_to: end.toISOString() }
}
