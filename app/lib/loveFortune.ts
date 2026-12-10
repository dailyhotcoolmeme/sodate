import KoreanLunarCalendar from 'korean-lunar-calendar'
import { Solar } from 'lunar-javascript'

export const FORTUNE_VERSION = 1
export type FortuneProfile = {
  birthday: string; gender: 'male' | 'female'; calendar: 'solar' | 'lunar'
  leapMonth: boolean; birthTime: string | null; region: string | null
}
/** 국내 출생지의 대표 경도. GPS나 현재 위치를 요청하지 않는다. */
export const BIRTH_REGIONS = [
  { id: 'seoul', label: '서울', longitude: 126.978 }, { id: 'incheon', label: '인천', longitude: 126.705 },
  { id: 'gyeonggi', label: '경기', longitude: 127.009 }, { id: 'gangwon', label: '강원', longitude: 127.73 },
  { id: 'daejeon', label: '대전', longitude: 127.385 }, { id: 'sejong', label: '세종', longitude: 127.289 },
  { id: 'chungbuk', label: '충북', longitude: 127.489 }, { id: 'chungnam', label: '충남', longitude: 126.673 },
  { id: 'gwangju', label: '광주', longitude: 126.853 }, { id: 'jeonbuk', label: '전북', longitude: 127.148 },
  { id: 'jeonnam', label: '전남', longitude: 126.463 }, { id: 'daegu', label: '대구', longitude: 128.601 },
  { id: 'gyeongbuk', label: '경북', longitude: 128.505 }, { id: 'busan', label: '부산', longitude: 129.076 },
  { id: 'ulsan', label: '울산', longitude: 129.311 }, { id: 'gyeongnam', label: '경남', longitude: 128.692 },
  { id: 'jeju', label: '제주', longitude: 126.531 },
] as const
const GAN = '甲乙丙丁戊己庚辛壬癸', ZHI = '子丑寅卯辰巳午未申酉戌亥'
const ELEMENT = ['목', '화', '토', '금', '수']
const BRANCH_ELEMENT = [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4]
const SIX_PAIRS = [[0, 1], [2, 11], [3, 10], [4, 9], [5, 8], [6, 7]]
const TRIPLES = [[8, 0, 4], [11, 3, 7], [2, 6, 10], [5, 9, 1]]
export const fortuneDay = (now = Date.now()) => new Date(now + 9 * 3600000).toISOString().slice(0, 10)
const pad = (n: number) => String(n).padStart(2, '0')

/** 양/음력 날짜와 윤달 모두 실제 유효성을 검사하며 잘못된 날짜를 보정하지 않는다. */
export function birthSolarDate(profile: FortuneProfile, today = fortuneDay()): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(profile.birthday)) throw new Error('생년월일을 정확히 입력해주세요.')
  if (!['male', 'female'].includes(profile.gender)) throw new Error('성별을 선택해주세요.')
  if (!['solar', 'lunar'].includes(profile.calendar) || typeof profile.leapMonth !== 'boolean') throw new Error('양력·음력을 확인해주세요.')
  const [year, month, day] = profile.birthday.split('-').map(Number)
  if (year < 1900 || year > Number(today.slice(0, 4))) throw new Error('생년월일을 확인해주세요.')
  const calendar = new KoreanLunarCalendar()
  const valid = profile.calendar === 'solar' ? calendar.setSolarDate(year, month, day) : calendar.setLunarDate(year, month, day, profile.leapMonth)
  if (!valid) throw new Error(profile.calendar === 'lunar' ? '음력 날짜와 윤달 여부를 확인해주세요.' : '존재하지 않는 날짜입니다.')
  const solar = calendar.getSolarCalendar()
  const date = `${solar.year}-${pad(solar.month)}-${pad(solar.day)}`
  if (date > today) throw new Error('미래 날짜는 입력할 수 없어요.')
  if (profile.calendar === 'solar' && profile.leapMonth) throw new Error('윤달은 음력 생일에만 선택해주세요.')
  if (profile.birthTime !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(profile.birthTime)) throw new Error('태어난 시간을 시·분으로 입력해주세요.')
  if (profile.region !== null && !BIRTH_REGIONS.some(r => r.id === profile.region)) throw new Error('출생 지역을 다시 선택해주세요.')
  return date
}
function chart(date: string, time: string, minutes = 0) {
  const [y, m, d] = date.split('-').map(Number), [h, n] = time.split(':').map(Number)
  const clock = new Date(Date.UTC(y, m - 1, d, h, n) + Math.round(minutes * 60000))
  const result = Solar.fromYmdHms(clock.getUTCFullYear(), clock.getUTCMonth() + 1, clock.getUTCDate(), clock.getUTCHours(), clock.getUTCMinutes(), 0).getLunar().getEightChar()
  result.setSect(2) // 일주는 자정에 교체. 23시 야자시의 일주 경계를 명시적으로 고정한다.
  return result
}
export function birthPillars(profile: FortuneProfile) {
  const date = birthSolarDate(profile), time = profile.birthTime || '12:00'
  // 절기 계산 라이브러리의 UTC+8 시각과 한국 UTC+9 출생 순간을 맞춘다.
  const instant = chart(date, time, -60)
  const region = BIRTH_REGIONS.find(r => r.id === profile.region)
  const correction = profile.birthTime && region ? (region.longitude - 135) * 4 : 0
  const local = chart(date, time, correction)
  return { year: instant.getYear(), month: instant.getMonth(), day: local.getDay(),
    hour: profile.birthTime ? local.getTime() : null, solarBirthday: date,
    timeKnown: !!profile.birthTime, correctionMinutes: Math.round(correction) }
}
export type FortuneCardData = {
  version: number; date: string; score: number; title: string; description: string
  tags: string[]; action: string; basis: string; element: string; palette: 'pink' | 'blue'
}
const pair = (a: number, b: number) => SIX_PAIRS.some(p => p.includes(a) && p.includes(b) && a !== b)
const triple = (a: number, b: number) => a !== b && TRIPLES.some(p => p.includes(a) && p.includes(b))
const clamp = (n: number) => Math.max(40, Math.min(96, Math.round(n)))
/** 십성: 일간을 기준으로 오행의 생극과 천간 음양을 비교한다. */
function roleOf(self: number, other: number) {
  const relation = (Math.floor(other / 2) - Math.floor(self / 2) + 5) % 5
  const same = self % 2 === other % 2
  return { relation, name: [['비견', '겁재'], ['식신', '상관'], ['편재', '정재'], ['편관', '정관'], ['편인', '정인']][relation][same ? 0 : 1] }
}
const READINGS = [
  { title: '편한 모습이 더 매력적인 날', text: '나와 비슷한 기운이 들어와 평소의 취향과 말투가 잘 드러나는 날이에요. 상대에게 맞추기보다 내가 좋아하는 것을 하나 꺼내보세요.', action: '요즘 빠진 노래나 음식 이야기로 말문 열기', tags: ['취향 공유', '편안한 대화'] },
  { title: '표현할수록 가까워지는 날', text: '표현을 돕는 기운이 들어와 생각을 말로 풀기 좋은 날이에요. 마음에 드는 점이 있다면 돌려 말하기보다 짧고 구체적으로 전해보세요.', action: '마음에 든 점을 한 가지 골라 솔직하게 말하기', tags: ['표현운 좋음', '가벼운 연락'] },
  { title: '작은 관심이 눈에 들어오는 날', text: '관심을 바깥으로 향하게 하는 기운이 들어오는 날이에요. 새로운 만남에서는 조건을 먼저 따지기보다 함께 있을 때 편한지 살펴보세요.', action: '상대의 취향을 한 가지 물어보고 기억하기', tags: ['새로운 관심', '만남에 집중'] },
  { title: '가벼운 약속이 이어지는 날', text: '관계를 차분하게 정리하는 기운이 들어와 약속이나 태도가 눈에 띄는 날이에요. 큰 확신을 얻으려 하기보다 다음에 만날 작은 계기를 만들어보세요.', action: '부담 없는 다음 만남을 구체적으로 제안하기', tags: ['약속운', '차분한 진전'] },
  { title: '잘 들어주는 사람이 되는 날', text: '생각을 정돈하고 상대를 이해하는 기운이 들어오는 날이에요. 내 이야기를 길게 하기보다 상대가 꺼낸 이야기에서 질문 하나를 이어보세요.', action: '상대가 했던 이야기 하나를 기억해 다시 물어보기', tags: ['공감하는 대화', '천천히 가까이'] },
]
const TEN_TONES: Record<string, { title: string; extra: string; action: string }> = {
  비견: { title: '편한 모습이 더 매력적인 날', extra: '서로의 공통점을 찾는 쪽에 힘을 실어보세요.', action: '서로 겹치는 취향 한 가지 찾아보기' },
  겁재: { title: '비교보다 내 마음을 보는 날', extra: '다른 사람의 반응과 비교하기보다 내 속도가 편한지 먼저 살펴보세요.', action: '남의 연애 이야기보다 내가 원하는 만남 생각하기' },
  식신: { title: '편안한 말에 마음이 열리는 날', extra: '맛있는 음식이나 소소한 일상처럼 부담 없는 주제가 잘 어울려요.', action: '최근 맛있게 먹은 음식 이야기 꺼내보기' },
  상관: { title: '한마디에 매력이 묻어나는 날', extra: '재치 있는 말이 장점이 될 수 있지만, 상대를 놀리는 농담은 한 번 더 생각해보세요.', action: '상대를 평가하는 말 대신 내 감정으로 말하기' },
  편재: { title: '새로운 취향이 궁금해지는 날', extra: '평소와 다른 사람이나 장소에도 열린 마음을 가져보세요.', action: '평소 안 가본 동네의 카페 한 곳 찾아보기' },
  정재: { title: '작은 배려가 오래 남는 날', extra: '눈에 띄는 표현보다 약속을 지키고 취향을 기억하는 모습이 잘 어울려요.', action: '상대가 좋아한다고 했던 것 하나 챙겨보기' },
  편관: { title: '끌려도 내 속도를 지키는 날', extra: '첫인상이 강하게 남더라도 마음을 확인할 시간은 넉넉히 가져보세요.', action: '바로 결론 내리지 않고 한 번 더 대화하기' },
  정관: { title: '성의 있는 태도가 통하는 날', extra: '약속 시간과 말투처럼 기본적인 태도에 조금 더 마음을 써보세요.', action: '만날 시간과 장소를 미리 확인해두기' },
  편인: { title: '새로운 시선이 필요한 날', extra: '답장 하나를 혼자 오래 해석하기보다 가볍게 물어보는 편이 나을 수 있어요.', action: '혼자 추측하던 것을 부담 없이 물어보기' },
  정인: { title: '잘 들어주는 마음이 닿는 날', extra: '급하게 조언하기보다 상대의 이야기를 끝까지 들어보세요.', action: '답을 주기 전에 상대 마음부터 한 번 물어보기' },
}

/** 임의 추첨/LLM 없음. 같은 명식·한국 날짜·규칙 버전은 항상 같은 카드. */
export function calculateLoveFortune(profile: FortuneProfile, date = fortuneDay()): FortuneCardData {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('날짜를 확인해주세요.')
  const natal = birthPillars(profile), today = chart(date, '12:00'), transit = chart(date, '12:00', -60)
  const self = GAN.indexOf(natal.day[0]), dayStem = GAN.indexOf(today.getDay()[0])
  const selfBranch = ZHI.indexOf(natal.day[1]), dayBranch = ZHI.indexOf(today.getDay()[1])
  const role = roleOf(self, dayStem), reading = READINGS[role.relation], tone = TEN_TONES[role.name]
  const harmony = pair(selfBranch, dayBranch), clash = (selfBranch + 6) % 12 === dayBranch
  const stemHarmony = (self + 5) % 10 === dayStem, group = triple(selfBranch, dayBranch)
  const partnerRelation = profile.gender === 'male' ? 2 : 3
  // 아래 배점은 서비스의 오락용 지표이며, 명리학의 공인 점수/성공 확률이 아니다.
  let score = 65 + [2, 9, 7, 6, 3][role.relation] + (role.relation === partnerRelation ? 5 : 0)
  score += harmony ? 12 : clash ? -10 : group ? 6 : 0
  if (stemHarmony) score += 8
  const monthRelation = roleOf(self, GAN.indexOf(transit.getMonth()[0])).relation
  const yearRelation = roleOf(self, GAN.indexOf(transit.getYear()[0])).relation
  score += [0, 3, 2, 2, 1][monthRelation] + [0, 2, 1, 1, 1][yearRelation]
  // 원국의 연주·월주도 포함한다. 일지(관계의 자리)보다 낮은 가중치를 쓴다.
  for (const pillar of [natal.year, natal.month]) {
    const branch = ZHI.indexOf(pillar[1])
    score += pair(branch, dayBranch) ? 2 : (branch + 6) % 12 === dayBranch ? -2 : 0
  }
  // 태어난 시각이 있으면 시주도 비교한다. 모르면 가상의 시주를 만들어 더하지 않는다.
  if (natal.hour) {
    const hourBranch = ZHI.indexOf(natal.hour[1])
    score += pair(hourBranch, dayBranch) ? 3 : (hourBranch + 6) % 12 === dayBranch ? -3 : 0
  }
  // 배우자궁(일지)의 오행과 오늘 기운의 관계도 소폭 반영한다.
  if (BRANCH_ELEMENT[selfBranch] === Math.floor(dayStem / 2)) score += 2
  const title = clash ? '답을 서두르지 않아도 되는 날' : harmony || stemHarmony ? '말이 잘 통하는 하루' : tone.title
  const ending = clash ? '다만 익숙한 흐름과 부딪히는 기운도 있어요. 답장이 늦거나 말이 다르게 들려도 오늘 한 번으로 결론 내리지는 마세요.'
    : harmony ? '특히 관계를 뜻하는 일지에 합이 들어와, 함께 좋아하는 것을 찾는 대화가 잘 어울려요.'
    : stemHarmony ? '오늘의 천간과 내 일간이 합을 이루어, 먼저 건넨 말이 대화를 이어주는 계기가 될 수 있어요.' : ''
  return { version: FORTUNE_VERSION, date, score: clamp(score), title, palette: profile.gender === 'male' ? 'blue' : 'pink',
    description: [reading.text, ending || tone.extra].filter(Boolean).join(' '),
    tags: clash ? ['천천히 확인', reading.tags[1]] : harmony ? ['대화운 좋음', reading.tags[1]] : reading.tags,
    action: clash ? '답장을 재촉하기보다 내 일상을 편하게 보내기' : tone.action,
    basis: `일간 ${natal.day[0]} · 오늘 ${today.getDay()} · ${role.name}${harmony ? ' · 일지 육합' : clash ? ' · 일지 충' : stemHarmony ? ' · 천간합' : ''}${natal.timeKnown ? '' : ' · 태어난 시간 미반영'}`,
    element: ELEMENT[Math.floor(self / 2)],
  }
}

/** 공유 경로에는 개인 출생 정보나 명식 자체를 전달하지 않는다. */
export function shareCardText(card: FortuneCardData) {
  return `오늘의 연애운 ${card.score}점\n${card.title}\n${card.description}\n오늘의 한 수: ${card.action}\n${card.date} · 소개팅모아`
}
