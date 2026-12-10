import { birthSolarDate, birthPillars, calculateLoveFortune, fortuneDay, shareCardText, type FortuneProfile } from '../lib/loveFortune'

const base: FortuneProfile = { birthday: '1996-05-21', gender: 'female', calendar: 'solar', leapMonth: false, birthTime: null, region: null }
describe('Korean calendar and saju calculation', () => {
  it('uses Korean leap-month conversion and rejects a nonexistent leap month', () => {
    expect(birthSolarDate({ ...base, birthday: '2017-05-01', calendar: 'lunar', leapMonth: true })).toBe('2017-06-24')
    expect(() => birthSolarDate({ ...base, birthday: '2017-03-01', calendar: 'lunar', leapMonth: true })).toThrow('윤달')
  })
  it('rejects invalid dates, gender, future dates, incomplete time and invalid region', () => {
    for (const bad of [{ birthday: '1996-02-31' }, { birthday: '2100-01-01' }, { gender: null }, { birthTime: '24:00' }, { region: 'unknown' }]) {
      expect(() => birthSolarDate({ ...base, ...bad } as FortuneProfile)).toThrow()
    }
  })
  it('matches the upstream four-pillars reference without regional correction', () => {
    const pillars = birthPillars({ ...base, birthday: '2005-12-23', birthTime: '08:37' })
    expect([pillars.year, pillars.month, pillars.day, pillars.hour]).toEqual(['乙酉', '戊子', '辛巳', '壬辰'])
  })
  it('does not fabricate an hour pillar when birth time is unknown', () => {
    expect(birthPillars(base).hour).toBeNull()
    expect(calculateLoveFortune(base, '2026-12-10').basis).toContain('태어난 시간 미반영')
  })
  it('uses Korean midnight for the daily result even when the device is abroad', () => {
    expect(fortuneDay(Date.parse('2026-12-10T14:59:59Z'))).toBe('2026-12-10')
    expect(fortuneDay(Date.parse('2026-12-10T15:00:00Z'))).toBe('2026-12-11')
  })
  it('is deterministic and different transits produce distinct daily results', () => {
    const one = calculateLoveFortune(base, '2026-12-10')
    expect(calculateLoveFortune(base, '2026-12-10')).toEqual(one)
    expect(calculateLoveFortune(base, '2026-12-11').basis).not.toBe(one.basis)
    expect(one.basis).toContain('戊午') // KASI 2026-12-10 일진
  })
  it('limits the entertainment score and derives different readings across a full cycle', () => {
    const cards = Array.from({ length: 60 }, (_, i) => calculateLoveFortune(base, new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10)))
    expect(cards.every(c => c.score >= 40 && c.score <= 96)).toBe(true)
    expect(new Set(cards.map(c => c.title)).size).toBeGreaterThanOrEqual(5)
    expect(new Set(cards.map(c => c.score)).size).toBeGreaterThan(8)
    expect(cards.some(c => c.basis.includes('일지 충'))).toBe(true)
    expect(cards.some(c => c.basis.includes('일지 육합'))).toBe(true)
  })
  it('does not include birth date, sex, region or the natal chart in public sharing content', () => {
    const card = calculateLoveFortune(base, '2026-12-10')
    const shared = shareCardText(card)
    expect(shared).not.toContain(base.birthday); expect(shared).not.toContain('female')
    expect(shared).not.toContain('일간'); expect(shared).toContain('소개팅모아')
    expect(Object.keys(card)).not.toEqual(expect.arrayContaining(['birthday', 'gender', 'region']))
  })
  it('selects blue for male and pink for female in both on-screen and shared card data', () => {
    expect(calculateLoveFortune({ ...base, gender: 'male' }, '2026-12-10').palette).toBe('blue')
    expect(calculateLoveFortune(base, '2026-12-10').palette).toBe('pink')
  })
})
