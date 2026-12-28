import type { Scrub } from '@/components/map/useTrailCursor'
import { useState } from 'react'
import { Column, FieldGroup, RNHostView, Row, Spacer, Text as FormText } from '@expo/ui'
import { Pressable, Text, useWindowDimensions } from 'react-native'
import { SymbolView } from 'expo-symbols'
import { trailSummary, type TrailRecord } from '@/lib/mapApps/trailDetails'
import { terrainInfoFor } from '@/lib/mapApps/trailTerrain'
import { InfoPopover } from '../components/native/InfoPopover'
import { LocalWeather } from '../components/LocalWeather'
import { Sheet } from '../components/native/Sheet'
import { MapEntry } from '../components/native/MapEntry'
import { ChapterStep } from '../components/native/ChapterStep'
import type { TrailChooser } from '@/lib/mapApps/miniMapSelection'
import { PROFILE_SHEET_HEIGHT, ProfileSummary } from '../components/ProfileSummary'
import { nativeTouch } from '../components/ProfileTouch'
import { useTheme } from '../components/theme'
import { Swatch } from '../maps/Legend'

type TrailProps = {
  onScrub: Scrub
  row: TrailRecord
  estimating: boolean
  routeKey: string
  reversed: boolean
  reverse(): void
}

function TrailTitle({ name, chooser }: { name: string; chooser: TrailChooser }) {
  const theme = useTheme()
  const { index, names, position, select } = chooser
  // Leave space for Close and both step buttons, even for very long names.
  const titleWidth = Math.max(88, Math.min(190, useWindowDimensions().width - 236))
  return (
    <Row alignment="center" spacing={0}>
      <ChapterStep direction="previous" subject="trail" onPress={() => select(index - 1)} />
      <MapEntry
        id="choose-trail"
        title={name + ', ' + position + ', choose trail'}
        actions={names.map((label, i) => ({
          id: 'choose-trail-' + i,
          label,
          selected: index === i,
          onPress: () => select(i),
        }))}
      >
        <Column spacing={1} alignment="center" style={{ width: titleWidth }}>
          <FormText numberOfLines={1} textStyle={{ color: theme.label, fontSize: 16, fontWeight: '600' }}>
            {name}
          </FormText>
          <Row alignment="center" spacing={5}>
            <FormText numberOfLines={1} textStyle={{ color: theme.secondaryLabel, fontSize: 12 }}>
              {position}
            </FormText>
            <RNHostView matchContents>
              <SymbolView
                name={{ ios: 'chevron.down', android: 'expand_more' }}
                size={11}
                weight="semibold"
                tintColor={theme.secondaryLabel}
              />
            </RNHostView>
          </Row>
        </Column>
      </MapEntry>
      <ChapterStep direction="next" subject="trail" onPress={() => select(index + 1)} />
    </Row>
  )
}

function Fact({ label, value, color }: { label: string; value: string; color?: string }) {
  const theme = useTheme()
  return (
    <Row alignment="center" spacing={6}>
      <FormText textStyle={{ color: theme.secondaryLabel }}>{label}</FormText>
      <Spacer flexible />
      {color ? (
        <RNHostView matchContents>
          <Swatch color={color} symbol="point" small />
        </RNHostView>
      ) : null}
      <FormText textStyle={{ textAlign: 'right', fontWeight: '500' }}>{value}</FormText>
    </Row>
  )
}

export function TrailSheet({
  row,
  close,
  estimating,
  chooser,
  routeKey,
  reversed,
  reverse,
  onScrub,
}: TrailProps & { close(): void; chooser?: TrailChooser }) {
  const [visible, setVisible] = useState(true)
  const [expanded, setExpanded] = useState(false)
  const [scrubbing, setScrubbing] = useState(false)
  const theme = useTheme()
  const { trail } = row
  const terrainInfo = terrainInfoFor(trail)
  const { stats, place, length, facts, others, profile, canReverse, profileColor } = trailSummary(row, reversed)
  const hasSummary = !!place || canReverse || stats.length > 0
  return (
    <Sheet
      compactHeight={profile ? PROFILE_SHEET_HEIGHT : undefined}
      expanded={expanded}
      onExpand={setExpanded}
      holdPosition={nativeTouch ? undefined : !!profile && scrubbing}
      title={row.name}
      visible={visible}
      onClose={() => setVisible(false)}
      onDismiss={close}
      titleContent={chooser && <TrailTitle name={row.name} chooser={chooser} />}
    >
      {hasSummary || facts.length ? (
        <FieldGroup.Section>
          {hasSummary ? (
            <ProfileSummary
              subtitle={place || (trail.estimated ? 'Estimated terrain' : '')}
              accessory={
                trail.estimated || canReverse ? (
                  <>
                    {trail.estimated ? <InfoPopover {...terrainInfo} /> : null}
                    {canReverse ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Reverse profile"
                        accessibilityState={{ selected: reversed }}
                        accessibilityHint="Swap start and end in the elevation chart"
                        onPress={reverse}
                        hitSlop={8}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 28 }}
                      >
                        <SymbolView
                          name={{ ios: 'arrow.left.arrow.right', android: 'swap_horiz' }}
                          size={15}
                          tintColor={theme.tint}
                        />
                        <Text style={{ fontSize: 13, fontWeight: '600', color: theme.tint }}>
                          {reversed ? 'Reversed' : 'Reverse'}
                        </Text>
                      </Pressable>
                    ) : null}
                  </>
                ) : null
              }
              stats={stats}
              chart={
                profile && length > 0
                  ? {
                      routeKey,
                      samples: profile,
                      distance: length,
                      onScrub,
                      color: profileColor,
                      reversed,
                      relative: !!trail.relative,
                      onTouching: setScrubbing,
                    }
                  : undefined
              }
            />
          ) : null}
          {estimating ? (
            <FormText textStyle={{ color: theme.secondaryLabel, fontSize: 13 }}>Estimating elevation…</FormText>
          ) : null}
          {facts.map(([label, value, color]) => (
            <Fact key={label} label={label} value={value} color={color} />
          ))}
        </FieldGroup.Section>
      ) : null}
      {others.length ? (
        <FieldGroup.Section title="Other ratings">
          {others.map(([label, value, color]) => (
            <Fact key={label} label={label} value={value} color={color} />
          ))}
        </FieldGroup.Section>
      ) : null}
      <LocalWeather at={trail.at} location={row.region} />
      {trail.description ? (
        <FieldGroup.Section title="Description">
          <FormText>{trail.description}</FormText>
        </FieldGroup.Section>
      ) : null}
      {trail.report ? (
        <FieldGroup.Section title="Historical report">
          <FormText>{trail.report}</FormText>
        </FieldGroup.Section>
      ) : null}
    </Sheet>
  )
}
