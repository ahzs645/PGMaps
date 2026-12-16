import { BIVARIATE_3X3_PALETTE } from '@/lib/mapApps/defaults'
import { parcels, boundaryLabel, type LegendSymbol } from '@/lib/mapApps/legend'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { SymbolView } from 'expo-symbols'
import { legendModes } from '@/lib/mapApps/controls'
import { BareRow } from '../components/native/BareRow'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { useLayoutEffect, useState } from 'react'
import { useReduceMotion } from '../components/useMapMotion'
import { LayoutAnimation, Pressable, ScrollView, Text as Label, useWindowDimensions, View } from 'react-native'
import { Glass } from '../components/Glass'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useTheme } from '../components/theme'
import type { Workspace } from './useMapWorkspace'

export function Swatch({ color, symbol, small = false }: { color: string; symbol?: LegendSymbol; small?: boolean }) {
  const theme = useTheme()
  const size = small ? 12 : 17
  const line = symbol === 'line'
  const outline = symbol === 'outline'
  return (
    <View style={{ width: size, height: size, justifyContent: 'center' }}>
      <View
        style={{
          width: size,
          height: line ? 3 : size,
          borderRadius: symbol === 'point' ? size / 2 : line ? 2 : 4,
          backgroundColor: outline ? 'transparent' : color,
          borderWidth: outline ? 2 : line ? 0 : 1,
          borderColor: outline ? color : theme.outline,
        }}
      />
    </View>
  )
}

const parcelKey = {
  title: 'ParcelMap',
  subtitle: boundaryLabel('parcelmap'),
  bins: [parcels.candidate, parcels.selected],
  ends: undefined,
}
function mapKey(w: Workspace) {
  return w.shown === 'parcelmap' ? parcelKey : w.legend
}

export function LegendDisplay({ w }: { w: Workspace }) {
  return (
    <FieldGroup.Section title="On the map">
      <BareRow>
        <SegmentedPicker label="Legend display" value={w.legendMode} options={legendModes} onChange={w.setLegendMode} />
      </BareRow>
    </FieldGroup.Section>
  )
}

// Schedule the layout change when the preference actually arrives from storage.
// Native layout interpolates the glass frame, including its width, in one pass.
export function useLegendExpansion(expanded: boolean) {
  const reduced = useReduceMotion()
  const [visible, setVisible] = useState(expanded)
  useLayoutEffect(() => {
    if (visible === expanded) return
    if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(240, 'easeInEaseOut', 'opacity'))
    setVisible(expanded)
  }, [expanded, reduced, visible])
  return visible
}

type LegendEntry = {
  palette?: readonly { color: string; label: string }[]
  dashed?: boolean
  label: string
  color: string
  symbol?: LegendSymbol
  count?: number
  layer?: string
}

export function LegendRows({
  entries,
  maxHeight,
  footer,
  layers,
}: {
  footer?: React.ReactNode
  entries: readonly LegendEntry[]
  maxHeight: number
  layers?: Pick<Workspace, 'hidden' | 'toggleLayer'>
}) {
  const theme = useTheme()
  return (
    <ScrollView
      nestedScrollEnabled
      style={{ maxHeight, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: 11, paddingBottom: 7 }}
    >
      {entries.map(({ label, color, symbol, count, layer, dashed, palette }, i) => {
        const hidden = layer && layers?.hidden.includes(layer)
        const content = (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 3 }}>
            {hidden ? (
              <SymbolView
                name={{ ios: 'eye.slash', android: 'visibility_off' }}
                size={14}
                tintColor={theme.secondaryLabel}
              />
            ) : palette?.length ? (
              <View style={{ flexDirection: 'row', width: 22, gap: dashed ? 1 : 0 }}>
                {palette.map((item) => (
                  <View key={item.label} style={{ backgroundColor: item.color, height: 4, flex: 1 }} />
                ))}
              </View>
            ) : dashed ? (
              <View style={{ flexDirection: 'row', gap: 2 }}>
                {[0, 1].map((i) => (
                  <View key={i} style={{ width: 5, height: 3, backgroundColor: color }} />
                ))}
              </View>
            ) : (
              <Swatch small color={color} symbol={symbol} />
            )}
            <Label style={{ color: hidden ? theme.secondaryLabel : theme.label, flexShrink: 1, fontSize: 13 }}>
              {label}
            </Label>
            {count != null ? (
              <Label
                style={{ marginLeft: 'auto', fontVariant: ['tabular-nums'], fontSize: 12, color: theme.secondaryLabel }}
              >
                {count.toLocaleString()}
              </Label>
            ) : null}
          </View>
        )
        return layer && layers ? (
          <Pressable
            key={layer}
            testID={'legend-layer-' + layer}
            accessibilityRole="switch"
            accessibilityLabel={label + ' layer' + (count == null ? '' : ', ' + count.toLocaleString())}
            accessibilityState={{ checked: !hidden }}
            onPress={() => layers.toggleLayer(layer)}
            style={({ pressed }) => ({ minHeight: 32, justifyContent: 'center', opacity: pressed ? 0.55 : 1 })}
          >
            {content}
          </Pressable>
        ) : (
          <View key={i}>{content}</View>
        )
      })}
      {footer}
    </ScrollView>
  )
}

/** Story readers and imported maps share the same expandable map key. */
export function CompactLegend({
  testID,
  label,
  initiallyExpanded = false,
  ...rows
}: React.ComponentProps<typeof LegendRows> & { testID: string; label: string; initiallyExpanded?: boolean }) {
  const theme = useTheme()
  const [expanded, setOpen] = useState(initiallyExpanded)
  const open = useLegendExpansion(expanded)
  return (
    <Glass style={{ alignSelf: 'flex-start', flexShrink: 1, maxWidth: '80%', borderRadius: 20 }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ flexDirection: 'row', minHeight: 44, alignItems: 'center', gap: 8, paddingHorizontal: 14 }}
      >
        <SymbolView name={{ ios: 'square.3.layers.3d', android: 'layers' }} size={17} tintColor={theme.label} />
        <Label style={{ color: theme.label, fontSize: 14, fontWeight: '600' }}>Legend</Label>
        <SymbolView
          name={open ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }}
          size={12}
          tintColor={theme.secondaryLabel}
        />
      </Pressable>
      {open ? <LegendRows {...rows} /> : null}
    </Glass>
  )
}

export function MapKey({ w }: { w: Workspace }) {
  const theme = useTheme()
  const { height, width } = useWindowDimensions()
  const expanded = useLegendExpansion(w.legendMode === 'expanded')
  const c = mapKey(w)
  if (!c || w.inField || !c.bins.length) return null
  const ramp = c.ends
    ? c.bins.filter((b) => !b.noData)
    : c.bins.filter((b) => !('layer' in b && b.layer && w.hidden.includes(b.layer)))
  const endpointStyle = { fontSize: 11, color: theme.label, fontWeight: '500' as const }
  const matrix = w.shown === 'correlate' && w.toolInputs.places[0]?.facts?.lab?.kind === 'correlate'
  const label = ['Map legend', c.title, c.subtitle, ...(c.ends ?? [])].filter(Boolean).join(', ')
  return (
    <Glass style={{ alignSelf: 'flex-start', maxWidth: '96%', borderRadius: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable
          testID="open-legend"
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint="Opens legend settings and details"
          onPress={() => w.setPanel('legend')}
          style={{
            flexShrink: 1,
            flexGrow: 1,
            minHeight: 44,
            paddingLeft: 11,
            paddingVertical: 6,
            gap: 4,
            justifyContent: 'center',
          }}
        >
          <Label numberOfLines={1} style={{ flexShrink: 1, color: theme.label, fontSize: 14, fontWeight: '600' }}>
            {c.title +
              (w.colourChoice?.kind === 'canue' && !w.colourChoice.annual
                ? w.colourChoice.fixed
                  ? ' · Year scale'
                  : ' · Month scale'
                : '')}
          </Label>
          {c.subtitle ? (
            <Label numberOfLines={1} style={{ fontSize: 12, color: theme.secondaryLabel }}>
              {c.subtitle}
            </Label>
          ) : null}
          {!expanded ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              {c.ends ? <Label style={endpointStyle}>{c.ends[0]}</Label> : null}
              {matrix ? (
                <>
                  <View style={{ gap: 1 }}>
                    {[...BIVARIATE_3X3_PALETTE].reverse().map((row, i) => (
                      <View key={i} style={{ flexDirection: 'row', gap: 1 }}>
                        {row.map((color) => (
                          <View key={color} style={{ width: 9, height: 9, backgroundColor: color, borderRadius: 1 }} />
                        ))}
                      </View>
                    ))}
                  </View>
                  <View>
                    <Label style={endpointStyle}>↑ Crime</Label>
                    <Label style={endpointStyle}>Population →</Label>
                  </View>
                </>
              ) : !c.ends ? (
                <>
                  {!ramp.length ? <Label style={endpointStyle}>All hidden</Label> : null}
                  {ramp.slice(0, 7).map((bin, i) => (
                    <Swatch small key={i} color={bin.color} symbol={bin.symbol} />
                  ))}
                  {ramp.length > 7 ? <Label style={endpointStyle}>{'+' + (ramp.length - 7)}</Label> : null}
                </>
              ) : (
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
              )}
              {c.ends ? <Label style={endpointStyle}>{c.ends[1]}</Label> : null}
            </View>
          ) : null}
        </Pressable>
        <Pressable
          testID="toggle-legend"
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Collapse legend' : 'Expand legend'}
          accessibilityState={{ expanded }}
          onPress={() => w.setLegendMode(expanded ? 'compact' : 'expanded')}
          style={{ width: 44, height: 44, justifyContent: 'center', alignItems: 'center' }}
        >
          <SymbolView
            name={
              expanded ? { ios: 'chevron.up', android: 'expand_less' } : { ios: 'chevron.down', android: 'expand_more' }
            }
            size={15}
            tintColor={theme.secondaryLabel}
          />
        </Pressable>
      </View>
      {expanded ? (
        <LegendRows
          entries={c.bins}
          layers={w}
          maxHeight={Math.min(244, Math.round(height * (width > height ? 0.25 : 0.31)))}
        />
      ) : null}
    </Glass>
  )
}

export function Legend({ w }: { w: Workspace }) {
  const theme = useTheme()
  const c = w.legend
  if (w.shown === 'parcelmap')
    return (
      <FieldGroup.Section title={parcelKey.subtitle}>
        {parcelKey.bins.map((bin) => (
          <ListItem key={bin.label} leading={<Swatch color={bin.color} symbol={bin.symbol} />}>
            {bin.label}
          </ListItem>
        ))}
        <FieldGroup.SectionFooter>
          <Text>
            Tap a parcel to see its details. These are research candidates. Verify ownership and access separately.
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    )
  if (!c) return null
  return (
    <>
      {w.app.id === 'food' && c.bands ? (
        <FieldGroup.Section>
          <ListItem onPress={() => w.setMapChoice({ kind: 'hazard' })}>Show hazard ratings</ListItem>
        </FieldGroup.Section>
      ) : null}
      <FieldGroup.Section title={[c.title, c.subtitle].filter(Boolean).join(' · ')}>
        {c.bins.map(({ label, color, count, symbol, detail, layer }, i) => (
          <ListItem
            key={i}
            onPress={layer ? () => w.toggleLayer(layer) : undefined}
            leading={
              layer && w.hidden.includes(layer) ? (
                <RowIcon name={{ ios: 'eye.slash', android: 'visibility_off' }} tone="muted" />
              ) : (
                <Swatch color={color} symbol={symbol} />
              )
            }
            trailing={
              <Label style={{ color: theme.label, fontVariant: ['tabular-nums'], fontSize: 16, fontWeight: '500' }}>
                {count.toLocaleString()}
              </Label>
            }
          >
            {layer && w.hidden.includes(layer) ? label + ' · Hidden' : detail ? label + ' · ' + detail : label}
          </ListItem>
        ))}
        <FieldGroup.SectionFooter>
          <Text>
            {w.results.length.toLocaleString() +
              (w.results.length === 1 ? ' matching record.' : ' matching records across the map.') +
              (w.features.points.features.length && !w.individualPoints && (!w.offline || w.downloads.basemap)
                ? w.foodRings
                  ? ' Rings show the proportion of places in each band. The number counts places.'
                  : w.features.explorer
                    ? ' Numbered circles group places of the same colour.'
                    : ' Blue numbered circles group nearby points. Zoom in to see individual colours.'
                : '') +
              (w.colourChoice?.kind === 'canue' && !w.colourChoice.annual
                ? w.colourChoice.fixed
                  ? ' One scale covers all months in 2023.'
                  : ' Ranges reflect the distribution across the selected areas this month. Breaks vary by month.'
                : '') +
              (w.colourChoice?.kind === 'air' ? ' History covers only the stations in the chart.' : '') +
              (w.app.id === 'transit' ? ' Route counts refer to line features.' : '') +
              (w.app.id === 'water' ? ' Facility ratings are separate from current drinking water notices.' : '')}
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
