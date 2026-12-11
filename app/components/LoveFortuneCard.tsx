import React, { forwardRef } from 'react'
import Svg, { Circle, ClipPath, Defs, G, Image, Line, Mask, Rect, Text, TSpan } from 'react-native-svg'
import type { FortuneCardData } from '@/lib/loveFortune'
import { useAppFontFamily } from './AppTypography'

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
    const mediumFont = useAppFontFamily(), boldFont = useAppFontFamily('700')
    const p = card.palette === 'blue'
      ? { background: '#F1F7FF', decoration: '#E1EDFC', accent: '#3976BC', heading: '#456D9B', text: '#354C67', secondary: '#6D829C', line: '#D8E5F3', action: '#D7E8FC', actionText: '#244F7D' }
      : { background: '#FFF7FA', decoration: '#FCE7EF', accent: '#D94F80', heading: '#A64769', text: '#513E47', secondary: '#947C86', line: '#EEDAE2', action: '#F8DAE7', actionText: '#8E3456' }
    const body = cardLines(card.description), action = cardLines(card.action, 20)
    const actionY = 424 + body.length * 39 + 42
    const actionHeight = 92 + action.length * 39
    const height = actionY + actionHeight + 100
    return <Svg ref={ref} width={width} height={width * height / 720} viewBox={`0 0 720 ${height}`} fontFamily={mediumFont}
      accessibilityRole="image" accessibilityLabel={`오늘의 연애운 ${card.score}점. ${card.title}. ${card.description}. 오늘의 한 수: ${card.action}`}>
      <Defs><ClipPath id="fortune-card-frame"><Rect width="720" height={height} rx="32" /></ClipPath></Defs>
      <G clipPath="url(#fortune-card-frame)"><Rect width="720" height={height} rx="32" fill={p.background} />
        <Circle cx="654" cy="55" r="112" fill={p.decoration} />
        <Circle cx="696" cy="234" r="49" fill={p.decoration} /></G>
      <Text x="44" y="66" fill={p.heading} fontSize="26" fontFamily={boldFont} fontWeight={boldFont ? 'normal' : '600'}>오늘의 연애운</Text>
      <Text x="44" y="104" fill={p.secondary} fontSize="22">{cardDateLabel(card.date)}</Text>
      <Text x="40" y="238" fill={p.accent} fontSize="124" fontFamily={boldFont} fontWeight={boldFont ? 'normal' : '800'}>{card.score}</Text>
      <Text x="211" y="233" fill={p.heading} fontSize="32" fontFamily={boldFont} fontWeight={boldFont ? 'normal' : '600'}>점</Text>
      {!!avatarUri && <Image href={{ uri: avatarUri }} x="424" y="106" width="222" height="196" opacity={0.25} preserveAspectRatio="xMidYMid meet" />}
      <Text x="44" y="323" fill={p.text} fontSize="34" fontFamily={boldFont} fontWeight={boldFont ? 'normal' : '700'}>{card.title}</Text>
      {card.tags.map((tag, i) => <Text key={tag} x={44 + i * 300} y="369" fill={p.heading} fontSize="24">{tag}</Text>)}
      <Line x1="44" x2="676" y1="390" y2="390" stroke={p.line} />
      <Text x="44" y="437" fill={p.text} fontSize="27">
        {body.map((line, index) => <TSpan key={index} x="44" dy={index ? 39 : 0}>{line}</TSpan>)}
      </Text>
      <Rect x="32" y={actionY} width="656" height={actionHeight} rx="22" fill={p.action} />
      <Rect x="32" y={actionY + 25} width="6" height={actionHeight - 50} rx="3" fill={p.accent} />
      <Text x="60" y={actionY + 42} fill={p.accent} fontSize="25" fontFamily={boldFont} fontWeight={boldFont ? 'normal' : '700'}>오늘의 한 수</Text>
      <Text x="60" y={actionY + 87} fill={p.actionText} fontSize="30" fontFamily={boldFont} fontWeight={boldFont ? 'normal' : '700'}>
        {action.map((line, index) => <TSpan key={index} x="60" dy={index ? 39 : 0}>{line}</TSpan>)}
      </Text>
      {!!logoUri ? <><Defs><Mask id="fortune-wordmark-gray" style={{ maskType: 'alpha' }} maskUnits="userSpaceOnUse" x="444" y={height - 64} width="232" height="40">
        <Image href={{ uri: logoUri }} x="444" y={height - 64} width="232" height="40" preserveAspectRatio="xMaxYMid meet" />
      </Mask></Defs><Rect x="444" y={height - 64} width="232" height="40" fill="#969696" mask="url(#fortune-wordmark-gray)" /></>
        : <Text x="676" y={height - 33} textAnchor="end" fill="#969696" fontSize="28" fontFamily={boldFont} fontWeight={boldFont ? 'normal' : '800'}>♡소개팅모아</Text>}
    </Svg>
  },
)
