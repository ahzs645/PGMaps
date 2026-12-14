import { FieldGroup, ListItem } from '@expo/ui'
import { SymbolView } from 'expo-symbols'
import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import { Glass } from '../components/Glass'
import { useTheme } from '../components/theme'
import { LegendRows, Swatch, useLegendExpansion } from '../maps/Legend'
import type { Frame } from './sources'
import { storyKey } from './legend'

export function StoryLegend({ frame }: { frame: Frame }) {
  const entries = storyKey(frame)
  if (!entries.length) return null
  return (
    <FieldGroup.Section title="Legend">
      {entries.map((entry, i) => (
        <ListItem key={i} leading={<Swatch color={entry.color} symbol={entry.symbol} />}>
          {entry.label}
        </ListItem>
      ))}
    </FieldGroup.Section>
  )
}

export function StoryMapKey({ frame, height }: { frame: Frame; height: number }) {
  const theme = useTheme()
  const [expanded, setOpen] = useState(false)
  const open = useLegendExpansion(expanded)
  const entries = storyKey(frame)
  if (!entries.length) return null
  return (
    <Glass style={{ alignSelf: 'flex-start', maxWidth: '80%', borderRadius: 20 }}>
      <Pressable
        testID="story-legend"
        accessibilityRole="button"
        accessibilityLabel={
          frame.chapter === undefined ? 'Chapter legend' : 'Chapter ' + (frame.chapter + 1) + ' legend'
        }
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: 'row', minHeight: 44, alignItems: 'center', gap: 8, paddingHorizontal: 14 }}
      >
        <SymbolView name={{ ios: 'square.3.layers.3d', android: 'layers' }} size={17} tintColor={theme.label} />
        <Text style={{ color: theme.label, fontSize: 14, fontWeight: '600' }}>Legend</Text>
        <SymbolView
          name={open ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }}
          size={12}
          tintColor={theme.secondaryLabel}
        />
      </Pressable>
      {open ? <LegendRows entries={entries} maxHeight={Math.max(78, Math.min(228, height - 200))} /> : null}
    </Glass>
  )
}
