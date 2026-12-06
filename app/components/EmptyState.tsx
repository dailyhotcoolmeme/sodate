import { View, Text } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { useColors } from '@/hooks/useColors'

export default function EmptyState({
  icon,
  message,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name']
  message: string
}) {
  const c = useColors()
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }}>
      <Ionicons name={icon} size={56} color={c.textTertiary} accessible={false} />
      <Text style={{ fontSize: 15, lineHeight: 22, color: c.textSecondary, textAlign: 'center' }}>
        {message}
      </Text>
    </View>
  )
}
