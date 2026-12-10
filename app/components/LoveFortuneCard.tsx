import React, { forwardRef } from 'react'
import Svg, { Circle, ClipPath, Defs, G, Image, Line, Rect, Text, TSpan } from 'react-native-svg'
import type { FortuneCardData } from '@/lib/loveFortune'

/** 한글/영문/공백 폭을 구분해 공유 PNG에서도 줄임표 없이 본문을 보인다. */
export function cardLines(text: string, units = 23): string[] {
  const lines: string[] = []; let line = '', width = 0
  for (const char of text) {
    const size = /[\u0000-\u007f]/.test(char) ? (char === ' ' ? .32 : .55) : 1
    if (width + size > units && line) { lines.push(line.trim()); line = ''; width = 0 }
    line += char; width += size
  }
  if (line.trim()) lines.push(line.trim())
  return lines
}
export function cardDateLabel(date: string): string {
  const weekday = '일월화수목금토'[new Date(`${date}T00:00:00Z`).getUTCDay()]
  return `${date.replaceAll('-', '.')} (${weekday})`
}
export const LoveFortuneCard = forwardRef<Svg, { card: FortuneCardData; avatarUri?: string; logoUri?: string; width: number }>(
  function LoveFortuneCard({ card, avatarUri, logoUri, width }, ref) {
    const p = card.palette === 'blue'
      ? { background: '#F1F7FF', decoration: '#E1EDFC', accent: '#3976BC', heading: '#456D9B', text: '#354C67', secondary: '#6D829C', line: '#D8E5F3', action: '#E2EEFC' }
      : { background: '#FFF7FA', decoration: '#FCE7EF', accent: '#D94F80', heading: '#A64769', text: '#513E47', secondary: '#947C86', line: '#EEDAE2', action: '#FBE7EF' }
    const body = cardLines(card.description), action = cardLines(card.action, 22)
    const actionY = 424 + body.length * 39 + 42
    const height = actionY + 245
    return <Svg ref={ref} width={width} height={width * height / 720} viewBox={`0 0 720 ${height}`}
      accessibilityRole="image" accessibilityLabel={`오늘의 연애운 ${card.score}점. ${card.title}. ${card.description}. 오늘의 한 수: ${card.action}`}>
      <Defs><ClipPath id="fortune-card-frame"><Rect width="720" height={height} rx="32" /></ClipPath></Defs>
      <G clipPath="url(#fortune-card-frame)"><Rect width="720" height={height} rx="32" fill={p.background} />
        <Circle cx="654" cy="55" r="112" fill={p.decoration} />
        <Circle cx="696" cy="234" r="49" fill={p.decoration} /></G>
      <Text x="44" y="66" fill={p.heading} fontSize="26" fontWeight="600">오늘의 연애운</Text>
      <Text x="44" y="104" fill={p.secondary} fontSize="22">{cardDateLabel(card.date)}</Text>
      <Text x="40" y="238" fill={p.accent} fontSize="124" fontWeight="800">{card.score}</Text>
      <Text x="211" y="233" fill={p.heading} fontSize="32" fontWeight="600">점</Text>
      {!!avatarUri && <Image href={{ uri: avatarUri }} x="424" y="106" width="222" height="196" opacity={0.8} preserveAspectRatio="xMidYMid meet" />}
      <Text x="44" y="323" fill={p.text} fontSize="34" fontWeight="700">{card.title}</Text>
      {card.tags.map((tag, i) => <Text key={tag} x={44 + i * 300} y="369" fill={p.heading} fontSize="24">{tag}</Text>)}
      <Line x1="44" x2="676" y1="390" y2="390" stroke={p.line} />
      <Text x="44" y="437" fill={p.text} fontSize="27">
        {body.map((line, index) => <TSpan key={index} x="44" dy={index ? 39 : 0}>{line}</TSpan>)}
      </Text>
      <Rect x="32" y={actionY} width="656" height="145" rx="22" fill={p.action} />
      <Text x="54" y={actionY + 40} fill={p.heading} fontSize="23" fontWeight="700">오늘의 한 수</Text>
      <Text x="54" y={actionY + 83} fill={p.text} fontSize="27">
        {action.map((line, index) => <TSpan key={index} x="54" dy={index ? 36 : 0}>{line}</TSpan>)}
      </Text>
      {!!logoUri ? <Image href={{ uri: logoUri }} x="44" y={height - 64} width="232" height="40" preserveAspectRatio="xMinYMid meet" />
        : <Text x="44" y={height - 33} fill={p.accent} fontSize="28" fontWeight="800">소개팅모아</Text>}
    </Svg>
  },
)
