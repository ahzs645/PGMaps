import { FieldGroup, ListItem, Text } from '@expo/ui'
import { SymbolView } from 'expo-symbols'
import { Pressable, Text as Label, View } from 'react-native'
import { Glass } from '../components/Glass'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useTheme } from '../components/theme'
import type { Workspace } from './useMapWorkspace'

export function Swatch({ color }: { color: string }) {
  const theme = useTheme()
  return (
    <View
      style={{
        width: 17,
        height: 17,
        borderRadius: 5,
        backgroundColor: color,
        borderWidth: 1,
        borderColor: theme.outline,
      }}
    />
  )
}

export function MapKey({ w }: { w: Workspace }) {
  const theme = useTheme()
  const c = w.colours
  if (!c || w.inField || !c.bins.length) return null
  const ramp = c.ends ? c.bins.filter((b) => !b.noData) : c.bins
  const endpointStyle = { fontSize: 11, color: theme.label, fontWeight: '500' as const }
  return (
    <Pressable
      testID="open-legend"
      accessibilityRole="button"
      accessibilityLabel={['Map legend', c.title, c.subtitle, ...(c.ends ?? [])].filter(Boolean).join(', ')}
      onPress={() => w.setPanel('legend')}
      style={{ alignSelf: 'flex-start', maxWidth: '84%' }}
    >
      <Glass interactive style={{ minWidth: 150, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'space-between' }}>
          <Label numberOfLines={1} style={{ flexShrink: 1, color: theme.label, fontSize: 14, fontWeight: '600' }}>
            {c.title +
              (w.colourChoice?.kind === 'canue' ? (w.colourChoice.fixed ? ' · Year scale' : ' · Month scale') : '')}
          </Label>
          <SymbolView
            name={{ ios: 'chevron.right', android: 'chevron_right' }}
            size={13}
            tintColor={theme.secondaryLabel}
          />
        </View>
        {c.subtitle ? (
          <Label numberOfLines={1} style={{ fontSize: 12, color: theme.secondaryLabel }}>
            {c.subtitle}
          </Label>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {c.ends ? <Label style={endpointStyle}>{c.ends[0]}</Label> : null}
          <View
            style={{
              flex: 1,
              minWidth: 72,
              flexDirection: 'row',
              gap: 1,
              height: 7,
              overflow: 'hidden',
              borderRadius: 4,
            }}
          >
            {ramp.map((bin, i) => (
              <View key={i} style={{ flex: 1, backgroundColor: bin.color }} />
            ))}
          </View>
          {c.ends ? <Label style={endpointStyle}>{c.ends[1]}</Label> : null}
        </View>
      </Glass>
    </Pressable>
  )
}

export function Legend({ w }: { w: Workspace }) {
  const theme = useTheme()
  const c = w.colours
  if (!c) return null
  return (
    <>
      {w.app.id === 'food' && c.bands ? (
        <FieldGroup.Section>
          <ListItem onPress={() => w.setMapChoice({ kind: 'hazard' })}>Show hazard ratings</ListItem>
        </FieldGroup.Section>
      ) : null}
      <FieldGroup.Section title={[c.title, c.subtitle].filter(Boolean).join(' · ')}>
        {c.bins.map(({ label, color, count }, i) => (
          <ListItem
            key={i}
            leading={<Swatch color={color} />}
            trailing={
              <Label style={{ color: theme.label, fontVariant: ['tabular-nums'], fontSize: 16, fontWeight: '500' }}>
                {count.toLocaleString()}
              </Label>
            }
          >
            {label}
          </ListItem>
        ))}
        <FieldGroup.SectionFooter>
          <Text>
            {w.results.length.toLocaleString() +
              (w.results.length === 1 ? ' matching record.' : ' matching records across the map.') +
              (w.features.points.features.length && !w.individualPoints && (!w.offline || w.offline.tiles)
                ? w.foodRings
                  ? ' Rings show the proportion of places in each band. The number counts places.'
                  : w.features.explorer
                    ? ' Numbered circles group places of the same colour.'
                    : ' Blue numbered circles group nearby points. Zoom in to see individual colours.'
                : '') +
              (w.colourChoice?.kind === 'canue'
                ? w.colourChoice.fixed
                  ? ' One scale covers all months in 2023.'
                  : ' Ranges reflect the distribution across the city this month. Breaks vary by month.'
                : '') +
              (w.colourChoice?.kind === 'air' ? ' History covers only the stations in the chart.' : '')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {w.canReset ? (
        <FieldGroup.Section>
          <ListItem
            testID="reset-colours"
            leading={<RowIcon name={ROW_ICONS.restart} />}
            onPress={() => w.setMapChoice(undefined)}
          >
            {w.app.id === 'food' ? 'Show default food map' : 'Reset map colours'}
          </ListItem>
        </FieldGroup.Section>
      ) : null}
    </>
  )
}
