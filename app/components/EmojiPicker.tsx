import { Text } from '@/components/AppTypography'
import React from 'react'
import { View, ScrollView, TouchableOpacity, StyleSheet } from 'react-native'
import { useColors } from '@/hooks/useColors'

/** Native Unicode glyphs; no remote requests, fonts, or extra native modules. */
export const EMOJI_OPTIONS = (
  '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😚 😋 😛 😜 🤪 😎 🤓 🧐 🤩 🥳 ' +
  '😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤯 😳 🥵 🥶 😱 😨 😰 😥 🤗 🤔 ' +
  '🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😮 😲 🥱 😴 🤤 😪 😵 🤐 🤧 🤒 🤕 🤑 🤠 😈 👻 💀 🤖 ' +
  '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 💕 💞 💓 💗 💖 💘 💝 💯 🔥 ✨ ⭐ 🌟 💫 🎉 🎊 🎈 🎁 ' +
  '👍 👎 👏 🙌 👐 🤲 🙏 🤝 👋 🤚 ✋ ✌️ 🤞 🤟 🤘 👌 💪 👀 🫶 🥹 🫠 🫡 🫣 🫢 🫥 ' +
  '🐱 🐶 🐹 🦦 🐰 🐻 🐼 🐥 🦊 🐸 🌸 🌷 🌹 🌻 🍀 🌈 ☀️ 🌙 ☁️ ☔ 🍎 🍓 🍑 🍊 🍉 🥕 ' +
  '🍔 🍕 🍜 🍣 🍰 🍩 🍪 🍫 ☕ 🍵 🧋 🥤 🍺 🍻 🥂 🍷 🎵 🎶 🎮 🎬 📚 🛌 🏃 🏠 🚶 💌'
).split(' ')

export type EmojiSelection = { start: number; end: number }
const highSurrogate = (code: number) => code >= 0xD800 && code <= 0xDBFF
const lowSurrogate = (code: number) => code >= 0xDC00 && code <= 0xDFFF
const insidePair = (text: string, offset: number) => offset > 0 && offset < text.length &&
  highSurrogate(text.charCodeAt(offset - 1)) && lowSurrogate(text.charCodeAt(offset))

/** RN selections and maxLength use UTF-16 offsets. Never split an emoji surrogate pair. */
export function insertEmojiAtSelection(text: string, selection: EmojiSelection | null, emoji: string, maxLength = 10000) {
  let start = Math.max(0, Math.min(text.length, selection?.start ?? text.length))
  let end = Math.max(start, Math.min(text.length, selection?.end ?? start))
  if (start === end) {
    if (insidePair(text, start)) start = end = start - 1
  } else {
    if (insidePair(text, start)) start -= 1
    if (insidePair(text, end)) end += 1
  }
  if (!emoji || text.length - (end - start) + emoji.length > maxLength) {
    return { text, selection: { start, end }, inserted: false }
  }
  const next = text.slice(0, start) + emoji + text.slice(end)
  const cursor = start + emoji.length
  return { text: next, selection: { start: cursor, end: cursor }, inserted: true }
}

export default function EmojiPicker({ onSelect, onClose, disabled = false }: {
  onSelect: (emoji: string) => void; onClose: () => void; disabled?: boolean
}) {
  const colors = useColors()
  return <View style={[s.panel, { backgroundColor: colors.surface }]} accessibilityLabel="이모지 선택 목록">
    <View style={s.header}>
      <Text style={[s.title, { color: colors.textSecondary }]}>이모지</Text>
      <TouchableOpacity onPress={onClose} disabled={disabled} accessibilityRole="button" accessibilityLabel="이모지 선택 닫기" hitSlop={8}>
        <Text style={[s.close, { color: colors.textSecondary }]}>닫기</Text>
      </TouchableOpacity>
    </View>
    <ScrollView style={s.scroll} contentContainerStyle={s.grid} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="always" nestedScrollEnabled>
      {EMOJI_OPTIONS.map(emoji => <TouchableOpacity key={emoji} accessibilityRole="button" accessibilityLabel={`${emoji} 이모지`}
        disabled={disabled} onPress={() => onSelect(emoji)} activeOpacity={0.6} style={s.cell}>
        <Text style={s.emoji}>{emoji}</Text>
      </TouchableOpacity>)}
    </ScrollView>
  </View>
}
const s = StyleSheet.create({
  panel: { borderRadius: 18, marginBottom: 9, overflow: 'hidden', paddingHorizontal: 8, paddingBottom: 6 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8, paddingTop: 11, paddingBottom: 6 },
  title: { fontSize: 13, fontWeight: '600' }, close: { fontSize: 12 },
  scroll: { maxHeight: 192 }, grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '16.666666%', minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 27, lineHeight: 36, includeFontPadding: false },
})
