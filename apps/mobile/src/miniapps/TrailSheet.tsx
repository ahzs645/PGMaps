import { ShareFigure } from '../widgets/ShareFigure'
import { profileFigure } from '@/lib/mapApps/seriesFigure'
import type { Scrub } from '@/components/map/useTrailCursor'
import { useState } from 'react'
import { Column, FieldGroup, RNHostView, Row, Spacer, Text as FormText } from '@expo/ui'
import { Pressable, Text, useWindowDimensions, View } from 'react-native'
import { requireNativeView, requireOptionalNativeModule } from 'expo'
import { SymbolView } from 'expo-symbols'
import { trailSummary, type TrailRecord } from '@/lib/mapApps/trailDetails'
import { terrainInfoFor } from '@/lib/mapApps/trailTerrain'
import { InfoPopover } from '../components/native/InfoPopover'
import { LocalWeather } from '../components/LocalWeather'
import { Sheet } from '../components/native/Sheet'
import { MapEntry } from '../components/native/MapEntry'
import { ChapterStep } from '../components/native/ChapterStep'
import type { TrailChooser } from '@/lib/mapApps/miniMapSelection'
import { useTheme } from '../components/theme'
import { Swatch } from '../maps/Legend'
import TrailProfileDOM from '../widgets/TrailProfileDOM'

// A phone running an older dev client can still open and scrub the chart.
const nativeTouch = !!requireOptionalNativeModule('PGMapsProfileTouch')
const ProfileTouch = nativeTouch ? requireNativeView<React.ComponentProps<typeof View>>('PGMapsProfileTouch') : View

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
  const profileHeight = trail.relative ? 122 : 146
  const { stats, place, length, facts, others, profile, canReverse, profileColor } = trailSummary(row, reversed)
  const hasSummary = !!place || canReverse || stats.length > 0
  return (
    <Sheet
      compactHeader
      compactHeight={profile ? 334 : undefined}
      containerColor={theme.dark ? theme.card + 'f0' : undefined}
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
            <>
              <RNHostView matchContents={{ vertical: true }}>
                <View style={{ gap: 8, paddingVertical: 1 }}>
                  {place || canReverse || trail.estimated ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text
                        style={{
                          flexGrow: 1,
                          flexShrink: 1,
                          minWidth: 0,
                          fontWeight: '500',
                          fontSize: 15,
                          color: theme.secondaryLabel,
                        }}
                      >
                        {place || (trail.estimated ? 'Estimated terrain' : '')}
                      </Text>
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
                    </View>
                  ) : null}
                  {stats.length > 0 ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly', gap: 8 }}>
                      {stats.map(([label, value, color]) => (
                        <View
                          key={label}
                          accessible
                          accessibilityLabel={label + ', ' + value}
                          style={{ alignItems: 'center', gap: 3, maxWidth: '100%' }}
                        >
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            {color ? <Swatch color={color} symbol="point" small /> : null}
                            <Text
                              style={{
                                color: theme.label,
                                fontSize: 17,
                                fontWeight: '600',
                                fontVariant: ['tabular-nums'],
                                textAlign: 'center',
                                flexShrink: 1,
                              }}
                            >
                              {value}
                            </Text>
                          </View>
                          <Text style={{ color: theme.secondaryLabel, fontSize: 12 }}>{label}</Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  {/* Keep UIKit's sheet pan out of chart touches. Only older clients
                    need the JS detent fallback, which can lag a fast drag. */}
                  {profile && length > 0 ? (
                    <ProfileTouch
                      style={{ height: profileHeight }}
                      collapsable={false}
                      onTouchStart={nativeTouch ? undefined : () => setScrubbing(true)}
                      onTouchEnd={nativeTouch ? undefined : () => setScrubbing(false)}
                      onTouchCancel={nativeTouch ? undefined : () => setScrubbing(false)}
                    >
                      <TrailProfileDOM
                        routeKey={routeKey}
                        samples={profile}
                        onScrub={onScrub}
                        color={profileColor}
                        reversed={reversed}
                        distance={length}
                        relative={!!trail.relative}
                        dark={theme.dark}
                        dom={{
                          style: { height: profileHeight, width: '100%', backgroundColor: 'transparent' },
                          scrollEnabled: false,
                          nestedScrollEnabled: true,
                          bounces: false,
                          unstable_useExpoModulesBridge: false,
                        }}
                      />
                    </ProfileTouch>
                  ) : null}
                </View>
              </RNHostView>
              {profile && length > 0 ? (
                <ShareFigure build={() => profileFigure(profile, length, trail.relative ? 'relative' : 'elevation')} />
              ) : null}
            </>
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
