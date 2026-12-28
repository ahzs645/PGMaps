import type { ComponentProps, ReactNode } from 'react'
import { RNHostView } from '@expo/ui'
import { Text, View } from 'react-native'
import { profileFigure } from '@/lib/mapApps/seriesFigure'
import { Swatch } from '../maps/Legend'
import { ShareFigure } from '../widgets/ShareFigure'
import TrailProfileDOM from '../widgets/TrailProfileDOM'
import { nativeTouch, ProfileTouch } from './ProfileTouch'
import { useTheme } from './theme'

/** Where a sheet that opens on this summary rests, so its chart shows whole above the map. */
export const PROFILE_SHEET_HEIGHT = 334

type Chart = Pick<ComponentProps<typeof TrailProfileDOM>, 'routeKey' | 'samples' | 'distance' | 'onScrub' | 'color'> & {
  reversed?: boolean
  relative?: boolean
  testID?: string
  /** Told while a finger is on the chart, where the phone cannot keep the drag from the sheet itself. */
  onTouching?(touching: boolean): void
}

/**
 * The top of a trail's, a run's, a lift's or a route's sheet: what it is, its figures in one row, then its elevation.
 * One component, so every such sheet has the same type, spacing and chart.
 */
export function ProfileSummary({
  subtitle,
  accessory,
  stats,
  chart,
}: {
  subtitle?: string
  /** Beside the subtitle. */
  accessory?: ReactNode
  stats: readonly (readonly [label: string, value: string, color?: string])[]
  chart?: Chart
}) {
  const theme = useTheme()
  const height = chart?.relative ? 122 : 146
  const touching = nativeTouch ? undefined : chart?.onTouching
  return (
    <>
      <RNHostView matchContents={{ vertical: true }}>
        <View style={{ gap: 8, paddingVertical: 1 }}>
          {subtitle || accessory ? (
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
                {subtitle}
              </Text>
              {accessory}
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
          {chart ? (
            <ProfileTouch
              style={{ height }}
              collapsable={false}
              testID={chart.testID}
              onTouchStart={touching && (() => touching(true))}
              onTouchEnd={touching && (() => touching(false))}
              onTouchCancel={touching && (() => touching(false))}
            >
              <TrailProfileDOM
                routeKey={chart.routeKey}
                samples={chart.samples}
                onScrub={chart.onScrub}
                color={chart.color}
                reversed={!!chart.reversed}
                distance={chart.distance}
                relative={!!chart.relative}
                dark={theme.dark}
                dom={{
                  style: { height, width: '100%', backgroundColor: 'transparent' },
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
      {chart ? (
        <ShareFigure
          build={() => profileFigure(chart.samples, chart.distance, chart.relative ? 'relative' : 'elevation')}
        />
      ) : null}
    </>
  )
}
