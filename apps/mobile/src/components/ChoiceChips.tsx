import { Pressable, StyleSheet, Text, View } from 'react-native'
import { RNHostView } from '@expo/ui'
import { SymbolView, type SymbolViewProps } from 'expo-symbols'
import { haptic } from './haptics'
import { useMapTheme } from './theme'

/** Small buttons that wrap over a form's width, for choices that each start something, such as a common search. */
export function ChoiceChips<T extends string>(props: {
  testID: string
  options: readonly { label: T; icon: SymbolViewProps['name'] }[]
  onPress(label: T): void
}) {
  const theme = useMapTheme()
  return (
    <RNHostView matchContents={{ vertical: true }}>
      <View testID={props.testID} style={styles.chips}>
        {props.options.map(({ label, icon }) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label}
            hitSlop={4}
            onPress={() => {
              haptic.select()
              props.onPress(label)
            }}
            style={({ pressed }) => [
              styles.chip,
              { backgroundColor: theme.surface, borderColor: theme.outline, opacity: pressed ? 0.6 : 1 },
            ]}
          >
            <SymbolView name={icon} size={16} tintColor={theme.tint} />
            <Text maxFontSizeMultiplier={1.4} style={{ fontSize: 15, color: theme.label }}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
    </RNHostView>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
  },
})
