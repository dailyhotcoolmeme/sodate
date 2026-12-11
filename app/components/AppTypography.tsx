import React, { createContext, forwardRef, useContext, type ReactNode } from 'react'
import { Text as NativeText, TextInput as NativeTextInput, StyleSheet, type TextProps, type TextInputProps, type TextStyle, type StyleProp } from 'react-native'
import { APP_FONT_ENABLED, appFontFamily } from '@/constants/typography'

const ReadyContext = createContext(false)
const WeightContext = createContext<TextStyle['fontWeight']>('400')

export function AppTypographyProvider({ ready, children }: { ready: boolean; children: ReactNode }) {
  return <ReadyContext.Provider value={APP_FONT_ENABLED && ready}>{children}</ReadyContext.Provider>
}

export function useAppFontFamily(weight: TextStyle['fontWeight'] = '400'): string | undefined {
  return useContext(ReadyContext) ? appFontFamily(weight) : undefined
}

export function useAppTextStyle(style?: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const ready = useContext(ReadyContext), inherited = useContext(WeightContext)
  const flat = StyleSheet.flatten(style)
  if (!ready || flat?.fontFamily) return style
  return [style, { fontFamily: appFontFamily(flat?.fontWeight ?? inherited), fontWeight: 'normal' }]
}

export type Text = NativeText
export const Text = forwardRef<NativeText, TextProps>(function AppText({ style, children, ...props }, ref) {
  const inherited = useContext(WeightContext)
  const weight = StyleSheet.flatten(style)?.fontWeight ?? inherited
  const fontStyle = useAppTextStyle(style)
  return <WeightContext.Provider value={weight}><NativeText {...props} ref={ref} style={fontStyle}>{children}</NativeText></WeightContext.Provider>
})

export type TextInput = NativeTextInput
export const TextInput = forwardRef<NativeTextInput, TextInputProps>(function AppTextInput({ style, ...props }, ref) {
  const fontStyle = useAppTextStyle(style)
  return <NativeTextInput {...props} ref={ref} style={fontStyle} />
})
