import { FieldGroup, ListItem } from '@expo/ui'
import { View } from 'react-native'
import { RowIcon, ROW_ICONS } from '../../components/native/RowIcon'
import type { FieldPreferences } from '../../storage/state'
import { accents } from '@/lib/mapApps/controls'
import { useTheme } from '../../components/theme'

/** The accent colour, offered the same way in Settings and under Map layers, Appearance. */
export function AccentSection({
  value = 'blue',
  onChange,
}: {
  value?: FieldPreferences['accent']
  onChange(accent: NonNullable<FieldPreferences['accent']>): void
}) {
  const theme = useTheme()
  return (
    <FieldGroup.Section title="Accent colour">
      {accents.map(({ value: accent, label, light, dark }) => (
        <ListItem
          key={accent}
          leading={
            <View style={{ backgroundColor: theme.dark ? dark : light, width: 22, height: 22, borderRadius: 11 }} />
          }
          trailing={accent === value ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
          onPress={() => onChange(accent)}
        >
          {label}
        </ListItem>
      ))}
    </FieldGroup.Section>
  )
}
