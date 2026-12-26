import { litterHexKey, pointDensityKeys, withPointDensity } from '@/lib/mapApps/densityLegend'
import {
  crashSizes,
  crashTypes,
  densityScale,
  heatLegend,
  mobilityKey,
  parcelKey,
  winterRangeKey,
} from '@/lib/mapApps/thematicLegends'
import { legendHeading } from '@/lib/legendHeading'
import { snowBasinKey } from '@/lib/mapApps/floodLegend'
import { gridLegend } from './canue'
import { gradientStop } from './gradientStop'
import { networkLegend } from '@/maps/networks/networkLegend'
import { BIVARIATE_3X3_PALETTE } from '@/lib/mapApps/defaults'
import {
  legendSections,
  sectionedLegend,
  type LegendGradient,
  type LegendSection,
  type LegendSize,
  type LegendEntry,
  type LegendSymbol,
} from '@/lib/mapApps/legend'
import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { SymbolView } from 'expo-symbols'
import { legendModes } from '@/lib/mapApps/controls'
import { RowContent } from '../components/native/RowContent'
import { BareRow } from '../components/native/BareRow'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { useId, useLayoutEffect, useState } from 'react'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useReduceMotion } from '../components/useMapMotion'
import {
  LayoutAnimation,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as Label,
  useWindowDimensions,
  View,
} from 'react-native'
import { Glass } from '../components/Glass'
import { RowIcon, ROW_ICONS } from '../components/native/RowIcon'
import { useMapTheme } from '../components/theme'
import type { Workspace } from './useMapWorkspace'

/** One continuous scale with its ends named, as the web's legend draws it. */
function GradientBar({ gradient, compact = false }: { gradient: LegendGradient; compact?: boolean }) {
  const theme = useMapTheme()
  const id = useId()
  const { colors, minLabel, maxLabel } = gradient
  const label = { color: theme.secondaryLabel, fontSize: 12 }
  return (
    <View
      accessible
      accessibilityLabel={minLabel + ' to ' + maxLabel}
      style={compact ? { flex: 1, minWidth: 96 } : { gap: 4, paddingVertical: 4 }}
    >
      <Svg width="100%" height={compact ? 7 : 9}>
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="100%" y2="0%">
            {colors.map((color, i) => (
              <Stop key={i} offset={i / Math.max(1, colors.length - 1)} {...gradientStop(color)} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" rx={4} fill={'url(#' + id + ')'} />
      </Svg>
      {compact ? null : (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 14 }}>
          <Label style={label}>{minLabel}</Label>
          <Label style={label}>{maxLabel}</Label>
        </View>
      )}
    </View>
  )
}

/** How big a mark gets, from one end to the other. */
function SizeKey({ size, divided = false }: { size: LegendSize; divided?: boolean }) {
  const theme = useMapTheme()
  const label = { color: theme.secondaryLabel, fontSize: 12 }
  return (
    <View
      accessible
      accessibilityLabel={'Mark size, ' + size.minLabel + ' to ' + size.maxLabel}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        ...(divided
          ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.outline, marginTop: 4, paddingTop: 5 }
          : { paddingVertical: 4 }),
      }}
    >
      <Label style={label}>{size.minLabel}</Label>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {size.sizes.map((width) => (
          <View
            key={width}
            style={{
              width,
              height: width,
              borderRadius: width / 2,
              backgroundColor: '#94a3b8',
              borderWidth: 1,
              borderColor: '#ffffff',
            }}
          />
        ))}
      </View>
      <Label style={label}>{size.maxLabel}</Label>
    </View>
  )
}

export function Swatch({ color, symbol, small = false }: { color: string; symbol?: LegendSymbol; small?: boolean }) {
  const theme = useMapTheme()
  const size = small ? 12 : 17
  if (symbol === 'diamond' || symbol === 'double-diamond') {
    const count = symbol === 'diamond' ? 1 : 2
    const side = size * (count === 1 ? 0.72 : 0.44)
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          width: size,
          height: size,
          gap: side * 0.35,
        }}
      >
        {Array.from({ length: count }, (_, i) => (
          <View
            key={i}
            style={{
              backgroundColor: color,
              width: side,
              height: side,
              transform: [{ rotate: '45deg' }],
              // A black diamond has to show on dark glass, as its run does on the dark map.
              borderColor: theme.dark ? 'rgba(235,235,245,0.75)' : theme.outline,
              borderWidth: theme.dark ? 1 : StyleSheet.hairlineWidth,
            }}
          />
        ))}
      </View>
    )
  }
  if (symbol === 'no-go') {
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: size * 0.14,
          borderColor: color,
          backgroundColor: '#ffffff',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{ width: size * 0.8, height: size * 0.14, backgroundColor: color, transform: [{ rotate: '45deg' }] }}
        />
      </View>
    )
  }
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

/** The web's rule: a lone group's name is the legend's title, never a second heading under one. */
function mapKey(w: Workspace) {
  const key = groupedKey(w)
  if (!key || !('sections' in key) || key.sections.length !== 1) return key
  const [section] = key.sections
  return {
    ...key,
    title: legendHeading(key.title, [section.title]).title,
    sections: [{ ...section, title: '' }],
  }
}

function groupedKey(w: Workspace) {
  if (w.canueGrid?.length) return gridLegend(w.canueGrid[0].value)
  if (w.extras?.walkability?.data) return mobilityKey
  const { litter } = w.extras
  if (w.legend && w.shown === 'openLitterMap' && litter && (w.extras.heat || litter.hexesOn))
    return sectionedLegend('Legend', [
      ...(w.extras.hidePoints ? [] : [{ title: w.legend.title, entries: w.legend.bins }]),
      ...(w.extras.heat ? [pointDensityKeys.openLitterMap] : []),
      ...(litter.hexesOn ? [litterHexKey] : []),
    ])
  if (w.legend && (w.extras.heat || w.airDensity)) {
    const id = w.shown
    if (id === 'air' || id === 'bcer' || id === 'crime' || id === 'water')
      return withPointDensity(id, w.legend, !w.extras.hidePoints)
  }
  const { surface, flood, icbc, wars } = w.extras
  if (w.legend && (w.shown === 'icbc' || w.shown === 'wars')) {
    const density = icbc?.density ?? wars?.density
    const types = w.shown === 'icbc' && icbc?.typed
    const winter = w.shown === 'wars' && wars?.winter.overlay?.show
    if (density || icbc?.points || winter) {
      const metric =
        density && 'weighting' in density ? (density.weighting === 'animals' ? 'animals' : 'reports') : 'crashes'
      const points = !density || density.points
      return sectionedLegend(
        icbc ? 'Legend' : w.legend.title,
        [
          ...(points
            ? [
                {
                  ...(types ? crashTypes : { entries: w.legend.bins }),
                  title: icbc?.shown ?? 'Species',
                  size: icbc && crashSizes,
                },
              ]
            : []),
          ...(density ? [densityScale(metric, density.colorRamp)] : []),
          ...(winter ? [winterRangeKey] : []),
        ],
        // The scale alone does not say that only some crashes are counted.
        icbc && !points && icbc.shownId !== 'all_crashes' ? icbc.shown : '',
      )
    }
  }
  if (w.shown === 'heatShade' && w.legend)
    return heatLegend(
      !!surface?.choice.enabled && !!surface.shown,
      [surface?.choice.enabled && surface.shown, surface?.pending ? 'Loading…' : ''].filter(Boolean).join(' · '),
      w.legend.bins,
    )
  if (w.shown === 'flood' && flood && w.legend)
    return sectionedLegend(
      flood.shownLabel,
      [{ title: w.legend.title, entries: w.legend.bins }, ...(flood.overlay?.visible ? [snowBasinKey] : [])],
      flood.loading
        ? 'Loading forecast…'
        : flood.failed
          ? 'Forecast unavailable'
          : flood.overlay?.visible
            ? ''
            : flood.shownLabel,
    )
  if (w.shown === 'network' && w.siteCounts) {
    const coverage = w.extras.overlay
    return networkLegend({
      sites: w.siteCounts,
      carriers: w.extras.network?.carriers.selected,
      technologies: coverage?.technologies
        .filter(({ tech }) => !coverage.hiddenTech.includes(tech))
        .map(({ tech }) => tech),
    })
  }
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

export function LegendGroup({
  title,
  divided,
  children,
}: {
  title?: string
  divided: boolean
  children: React.ReactNode
}) {
  const theme = useMapTheme()
  return (
    <View
      style={
        divided
          ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.outline, marginTop: 6, paddingTop: 7 }
          : undefined
      }
    >
      {title ? (
        <Label
          accessibilityRole="header"
          style={{ fontWeight: '600', color: theme.label, fontSize: 13, marginBottom: 2 }}
        >
          {title}
        </Label>
      ) : null}
      {children}
    </View>
  )
}

export function LegendRows({
  entries = [],
  sections,
  maxHeight,
  footer,
  layers,
}: {
  footer?: React.ReactNode
  entries?: readonly LegendEntry[]
  sections?: readonly LegendSection[]
  maxHeight: number
  layers?: Pick<Workspace, 'hidden' | 'toggleLayer'>
}) {
  const theme = useMapTheme()
  const { width, fontScale } = useWindowDimensions()
  function row(
    { label, color, symbol, count, layer, dashed, palette, detail }: LegendEntry,
    i: number,
    paired = false,
  ) {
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
          {detail ? label + ' · ' + detail : label}
        </Label>
        {!paired && count != null ? (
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
      <View key={i} style={paired ? { width: '50%', paddingRight: 3 } : undefined}>
        {content}
      </View>
    )
  }
  return (
    <ScrollView
      nestedScrollEnabled
      style={{ maxHeight, flexGrow: 0 }}
      contentContainerStyle={{ paddingHorizontal: 11, paddingBottom: 7 }}
    >
      {legendSections(entries, sections).map((section, index) => {
        const paired =
          section.columns === 2 && width >= 365 && fontScale <= 1.12 && !section.entries.some((e) => e.layer)
        return (
          <LegendGroup key={index} title={section.title} divided={index > 0}>
            {section.gradient ? (
              <GradientBar gradient={section.gradient} />
            ) : (
              <View style={paired ? { flexDirection: 'row', flexWrap: 'wrap' } : undefined}>
                {section.entries.map((e, i) => row(e, i, paired))}
              </View>
            )}
            {section.size ? <SizeKey divided size={section.size} /> : null}
          </LegendGroup>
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
  const theme = useMapTheme()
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
  const theme = useMapTheme()
  const { height, width } = useWindowDimensions()
  const expanded = useLegendExpansion(w.legendMode === 'expanded')
  const c = mapKey(w)
  if (!c || w.inField || !c.bins.length) return null
  const sections = legendSections(c.bins, 'sections' in c ? c.sections : undefined)
  const grouped = sections.some((section) => !!section.title)
  const groupedWidth = Math.min(260, width - 92)
  // Alone, a heatmap's collapsed legend is its scale; beside other layers it keeps the colour strip.
  const scale = sections.length === 1 ? sections[0].gradient : undefined
  const ramp = c.ends
    ? c.bins.filter((b) => !b.noData)
    : c.bins.filter((b) => !('layer' in b && b.layer && w.hidden.includes(b.layer)))
  const endpointStyle = { fontSize: 11, color: theme.label, fontWeight: '500' as const }
  const lab = w.toolInputs.places[0]?.facts?.lab
  const matrix = lab?.kind === 'correlate' && !lab.axis?.residual
  const label = ['Map legend', c.title, c.subtitle, ...(c.ends ?? [])].filter(Boolean).join(', ')
  return (
    <Glass
      style={{
        alignSelf: 'flex-start',
        maxWidth: expanded && grouped ? groupedWidth : '96%',
        // Two columns need a width to halve. Any other legend is as wide as its contents.
        width: expanded && sections.some((section) => section.columns === 2) ? groupedWidth : undefined,
        borderRadius: 16,
      }}
    >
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
                    <Label style={endpointStyle}>{'↑ ' + (lab.axis?.y ?? 'Crime')}</Label>
                    <Label style={endpointStyle}>{(lab.axis?.x ?? 'Population') + ' →'}</Label>
                  </View>
                </>
              ) : scale ? (
                <GradientBar compact gradient={scale} />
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
          sections={sections}
          layers={w}
          maxHeight={Math.min(grouped ? 344 : 244, Math.round(height * (width > height ? 0.25 : grouped ? 0.4 : 0.31)))}
        />
      ) : null}
    </Glass>
  )
}

export function Legend({ w }: { w: Workspace }) {
  const theme = useMapTheme()
  // Network controls in this sheet already show the swatches, filters and counts.
  if (w.shown === 'network' && w.extras.network) return null
  const key = mapKey(w)
  if (!key) return null
  const sections = legendSections(key.bins, 'sections' in key ? key.sections : undefined)
  const heading = [key.title, key.subtitle].filter(Boolean).join(' · ')
  const note = w.canueGrid?.length
    ? w.canueGrid.length > 1
      ? 'Loading next grid…'
      : 'Tap a grid cell for readings. Blank cells have no reading.'
    : w.shown === 'parcelmap'
      ? 'Tap a parcel to see its details. These are research candidates. Verify ownership and access separately.'
      : w.extras.walkability?.data
        ? ''
        : undefined
  return (
    <>
      {w.app.id === 'food' && w.legend?.bands ? (
        <FieldGroup.Section>
          <ListItem onPress={() => w.setMapChoice({ kind: 'hazard' })}>Show hazard ratings</ListItem>
        </FieldGroup.Section>
      ) : null}
      {sections.map(({ title, entries, gradient, size }, index) => (
        <FieldGroup.Section key={index} title={title || heading}>
          {gradient ? (
            <RowContent>
              <RNHostView matchContents={{ vertical: true }}>
                <GradientBar gradient={gradient} />
              </RNHostView>
            </RowContent>
          ) : null}
          {(gradient ? [] : entries).map(({ label, color, count, symbol, detail, layer }, i) => (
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
                count == null ? undefined : (
                  <Label style={{ color: theme.label, fontVariant: ['tabular-nums'], fontSize: 16, fontWeight: '500' }}>
                    {count.toLocaleString()}
                  </Label>
                )
              }
            >
              {layer && w.hidden.includes(layer) ? label + ' · Hidden' : detail ? label + ' · ' + detail : label}
            </ListItem>
          ))}
          {size ? (
            <RowContent>
              <RNHostView matchContents={{ vertical: true }}>
                <SizeKey size={size} />
              </RNHostView>
            </RowContent>
          ) : null}
          {note !== '' && index === sections.length - 1 && (
            <FieldGroup.SectionFooter>
              <Text>
                {note ??
                  w.results.length.toLocaleString() +
                    (w.results.length === 1 ? ' matching record.' : ' matching records across the map.') +
                    (w.features.points.features.length &&
                    !w.individualPoints &&
                    !w.extras.heat &&
                    (!w.offline || w.downloads.basemap)
                      ? w.foodRings || w.features.palette.length > 1
                        ? ' Rings show the proportion of places in each colour. The number counts places.'
                        : w.features.explorer
                          ? ' Numbered circles group places of the same colour.'
                          : ' Numbered circles group nearby points.'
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
          )}
        </FieldGroup.Section>
      ))}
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
