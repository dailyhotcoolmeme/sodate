import React from 'react'
import { Text as NativeText, TextInput as NativeTextInput, StyleSheet } from 'react-native'
import { render, fireEvent } from '@testing-library/react-native'
import { AppTypographyProvider, Text, TextInput } from '../components/AppTypography'
import { APP_FONT_FAMILIES } from '../constants/typography'

it('keeps original system typography until fonts are ready or when the preview is reverted', () => {
  const style = { fontSize: 17, lineHeight: 24, fontWeight: '700' as const }
  const screen = render(<AppTypographyProvider ready={false}><Text style={style}>본문</Text></AppTypographyProvider>)
  expect(StyleSheet.flatten(screen.UNSAFE_getByType(NativeText).props.style)).toEqual(style)
  screen.rerender(<AppTypographyProvider ready><Text style={style}>본문</Text></AppTypographyProvider>)
  expect(StyleSheet.flatten(screen.UNSAFE_getByType(NativeText).props.style)).toMatchObject({ fontFamily: APP_FONT_FAMILIES.bold, fontSize: 17, lineHeight: 24 })
  screen.rerender(<AppTypographyProvider ready={false}><Text style={style}>본문</Text></AppTypographyProvider>)
  expect(StyleSheet.flatten(screen.UNSAFE_getByType(NativeText).props.style)).toEqual(style)
})

it('inherits bold inside nested text while preserving an explicit regular span or icon font', () => {
  const screen = render(<AppTypographyProvider ready><Text style={{ fontWeight: '700' }}>
    제목 <Text testID="inherited">강조</Text><Text testID="regular" style={{ fontWeight: '400' }}>보통</Text>
    <Text testID="icon" style={{ fontFamily: 'Ionicons' }}>아이콘</Text>
  </Text></AppTypographyProvider>)
  expect(StyleSheet.flatten(screen.getByTestId('inherited').props.style).fontFamily).toBe(APP_FONT_FAMILIES.bold)
  expect(StyleSheet.flatten(screen.getByTestId('regular').props.style).fontFamily).toBe(APP_FONT_FAMILIES.medium)
  expect(StyleSheet.flatten(screen.getByTestId('icon').props.style).fontFamily).toBe('Ionicons')
})

it('applies the font to inputs while retaining multiline editing and native focus props', () => {
  const change = jest.fn(), focus = jest.fn()
  const screen = render(<AppTypographyProvider ready><TextInput accessibilityLabel="입력" autoFocus multiline
    value="첫 줄" onChangeText={change} onFocus={focus} style={{ fontSize: 15, lineHeight: 22 }} /></AppTypographyProvider>)
  const input = screen.UNSAFE_getByType(NativeTextInput)
  expect(StyleSheet.flatten(input.props.style)).toMatchObject({ fontFamily: APP_FONT_FAMILIES.medium, fontSize: 15, lineHeight: 22 })
  expect(input.props.autoFocus).toBe(true)
  fireEvent.changeText(input, '첫 줄\n둘째 줄'); fireEvent(input, 'focus')
  expect(change).toHaveBeenCalledWith('첫 줄\n둘째 줄'); expect(focus).toHaveBeenCalledTimes(1)
})
