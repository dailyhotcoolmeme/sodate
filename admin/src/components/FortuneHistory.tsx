import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

type FortuneRead = {
  id: string; device_id: string; platform: string; created_at: string
  properties: { date?: string; score?: number; title?: string; description?: string; action?: string; tags?: string[]
    birthday?: string; birthday_calendar?: string; birthday_leap_month?: boolean; age?: number; gender?: string; birth_region?: string | null }
}
const PAGE_SIZE = 30
const time = (value: string) => new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false })

export default function FortuneHistory({ from, to }: { from: string; to: string }) {
  const [page, setPage] = useState(0)
  const [device, setDevice] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [state, setState] = useState<{ rows: FortuneRead[]; count: number; loading: boolean; error: string }>({ rows: [], count: 0, loading: true, error: '' })
  useEffect(() => { setPage(0) }, [from, to, device])
  useEffect(() => {
    let alive = true
    setState(s => ({ ...s, loading: true, error: '' }))
    async function load() {
      try {
        let query = supabase.from('analytics_events')
          .select('id,device_id,platform,created_at,properties', { count: 'exact' })
          .eq('event_type', 'fortune_view')
          .gte('created_at', `${from}T00:00:00+09:00`).lte('created_at', `${to}T23:59:59.999+09:00`)
        if (device) query = query.eq('device_id', device)
        const { data, count, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false })
          .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1)
        if (error) throw error
        // 앱 공개 입력 경로로 들어온 자료이므로 잘못된 속성이 화면을 깨뜨리지 않게 추린다.
        const text = (value: unknown) => typeof value === 'string' ? value : undefined
        const rows: FortuneRead[] = (data || []).map(row => {
          const p = row.properties && typeof row.properties === 'object' ? row.properties : {}
          return { ...row, properties: { date: text(p.date), title: text(p.title), description: text(p.description), action: text(p.action),
            score: typeof p.score === 'number' && Number.isFinite(p.score) ? p.score : undefined,
            birthday: text(p.birthday), birthday_calendar: text(p.birthday_calendar), birthday_leap_month: p.birthday_leap_month === true,
            age: Number.isInteger(p.age) && p.age >= 0 && p.age < 150 ? p.age : undefined,
            gender: text(p.gender), birth_region: p.birth_region === null ? null : text(p.birth_region),
            tags: Array.isArray(p.tags) ? p.tags.filter((tag: unknown): tag is string => typeof tag === 'string') : [] } }
        })
        if (alive) setState({ rows, count: count || 0, loading: false, error: '' })
      } catch {
        if (alive) setState({ rows: [], count: 0, loading: false, error: '연애운 기록을 불러오지 못했습니다. 다시 시도해주세요.' })
      }
    }
    void load()
    return () => { alive = false }
  }, [from, to, device, page, refresh])

  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-base font-semibold text-gray-900">연애운 조회 기록</h2>
        <p className="text-xs text-gray-500 mt-1">이용자가 기록에 동의한 생년월일·나이·성별·출생 지역을 확인합니다. 기록은 12개월 보관됩니다.</p></div>
      <button onClick={() => setRefresh(n => n + 1)} className="rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-700">새로고침</button>
    </div>
    {device && <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">기기 {device}
      <button onClick={() => setDevice('')} className="text-pink-600">전체 기기 보기</button></div>}
    <p className="text-sm text-gray-600">조회 기록 <strong className="text-gray-900">{state.loading ? '…' : state.count.toLocaleString()}</strong>건</p>
    {state.loading ? <div role="status" className="bg-white rounded-xl border border-gray-200 p-10 text-center text-gray-400">불러오는 중...</div>
      : state.error ? <div role="alert" className="rounded-xl bg-red-50 p-5 text-sm text-red-600">{state.error}</div>
      : state.rows.length === 0 ? <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-sm text-gray-400">선택한 기간에 조회 기록이 없습니다.</div>
      : <div className="space-y-3">{state.rows.map(row => {
        const card = row.properties || {}
        return <article key={row.id} className="rounded-xl border border-gray-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500">
            <time dateTime={row.created_at}>{time(row.created_at)}</time>
            <div className="flex items-center gap-3"><span>{row.platform === 'ios' ? 'iPhone' : row.platform === 'android' ? 'Android' : row.platform}</span>
              <button onClick={() => setDevice(row.device_id)} title={row.device_id} className="text-pink-600">기기 {row.device_id.slice(0, 12)}</button></div>
          </div>
          {card.birthday ? <dl className="grid grid-cols-2 md:grid-cols-4 gap-3 rounded-lg bg-gray-50 p-3 text-sm">
            <div><dt className="text-xs text-gray-400">생년월일</dt><dd className="mt-1 text-gray-900">{card.birthday}<span className="ml-1 text-xs text-gray-500">{card.birthday_calendar === 'lunar' ? `음력${card.birthday_leap_month ? '·윤달' : ''}` : '양력'}</span></dd></div>
            <div><dt className="text-xs text-gray-400">나이</dt><dd className="mt-1 text-gray-900">{card.age === undefined ? '기록 없음' : `만 ${card.age}세`}</dd></div>
            <div><dt className="text-xs text-gray-400">성별</dt><dd className="mt-1 text-gray-900">{card.gender === 'male' ? '남성' : card.gender === 'female' ? '여성' : '기록 없음'}</dd></div>
            <div><dt className="text-xs text-gray-400">출생 지역</dt><dd className="mt-1 text-gray-900">{card.birth_region || '미입력'}</dd></div>
          </dl> : <p className="text-xs text-gray-400">이용자 정보 기록 없음 · 동의 전 또는 이전 버전 조회</p>}
          <div className="flex gap-3 items-center"><strong className="text-xl text-pink-600">{card.score ?? '—'}점</strong>
            <div><p className="text-sm font-semibold text-gray-900">{card.title || '제목 없음'}</p><p className="text-xs text-gray-400 mt-1">운세 날짜 {card.date || '—'}</p></div></div>
          <details className="text-sm text-gray-600"><summary className="cursor-pointer text-gray-500">풀이 결과</summary>
            <p className="mt-3 whitespace-pre-wrap leading-relaxed">{card.description || '—'}</p>
            <p className="mt-3 rounded-lg bg-pink-50 px-3 py-2"><span className="font-medium">오늘의 한 수</span> · {card.action || '—'}</p>
            {Array.isArray(card.tags) && <p className="mt-2 text-xs text-gray-400">{card.tags.join(' · ')}</p>}
          </details>
        </article>
      })}</div>}
    {!state.loading && !state.error && state.count > PAGE_SIZE && <div className="flex items-center justify-center gap-4 text-sm">
      <button disabled={page === 0} onClick={() => setPage(n => n - 1)} className="rounded-lg bg-gray-100 px-3 py-2 disabled:opacity-30">이전</button>
      <span className="text-gray-500">{page + 1} / {Math.ceil(state.count / PAGE_SIZE)}</span>
      <button disabled={(page + 1) * PAGE_SIZE >= state.count} onClick={() => setPage(n => n + 1)} className="rounded-lg bg-gray-100 px-3 py-2 disabled:opacity-30">다음</button>
    </div>}
  </section>
}
