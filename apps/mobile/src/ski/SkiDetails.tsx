import { ShareFigure } from '../widgets/ShareFigure'
import { profileFigure } from '@/lib/mapApps/seriesFigure'
import { useSyncExternalStore } from 'react'
import { FieldGroup, ListItem, RNHostView, Text } from '@expo/ui'
import { Marker } from '@maplibre/maplibre-react-native'
import { View } from 'react-native'
import { createTrailCursor } from '@/components/map/useTrailCursor'
import {
  areaHectares,
  connections,
  itemProfile,
  metres,
  mostlyInside,
  pointAlong,
  ratingColor,
  ratingLabel,
  rise,
  type SkiHill,
  type SkiItem,
} from '@/pages/dev-ski-hills/skiHill'
import { reportDate, reportedState, type RunReport } from '@/pages/dev-ski-hills/runReport'
import { useTheme } from '../components/theme'
import { Supporting } from '../components/native/Supporting'
import { ProfileTouch } from '../location/ActivityPanel'
import TrailProfileDOM from '../widgets/TrailProfileDOM'

export function details(item: SkiItem) {
  if (item.type === 'run') return [item.subtitle, metres(item.run.lengthM), rise(item.run.dropM) + ' drop'].join(' · ')
  if (item.type === 'lift')
    return [item.subtitle, metres(item.lift.lengthM), rise(item.lift.topM - item.lift.bottomM) + ' climb'].join(' · ')
  if (item.type === 'area')
    return [item.subtitle, ratingLabel(item.area.rating), Math.round(areaHectares(item.area)) + ' ha'].join(' · ')
  return item.subtitle
}

export function skiProfile(item: SkiItem) {
  const profile = itemProfile(item)
  if (profile) return { ...profile, cursor: createTrailCursor(false) }
}
type Profile = NonNullable<ReturnType<typeof skiProfile>>

export function SkiMarker({ profile }: { profile: Profile }) {
  const { cursor, line, color } = profile
  const reading = useSyncExternalStore(cursor.subscribe, cursor.read, cursor.read)
  if (!reading) return null
  return (
    <Marker id="ski-profile-position" lngLat={pointAlong(line, reading.fraction)} pointerEvents="none">
      <View
        style={{ width: 16, height: 16, borderRadius: 8, borderWidth: 3, borderColor: 'white', backgroundColor: color }}
      />
    </Marker>
  )
}

export function SkiChart({ profile, routeKey }: { profile: Profile; routeKey: string }) {
  const theme = useTheme()
  return (
    <>
      <RNHostView matchContents={{ vertical: true }}>
        <ProfileTouch style={{ height: 146 }} collapsable={false} testID="ski-profile">
          <TrailProfileDOM
            routeKey={routeKey}
            samples={profile.samples}
            onScrub={profile.cursor.move}
            color={theme.dark && profile.color === ratingColor('advanced') ? theme.tint : profile.color}
            reversed={false}
            distance={profile.distance}
            relative={false}
            dark={theme.dark}
            dom={{
              style: { height: 146, width: '100%', backgroundColor: 'transparent' },
              scrollEnabled: false,
              nestedScrollEnabled: true,
              bounces: false,
              unstable_useExpoModulesBridge: false,
            }}
          />
        </ProfileTouch>
      </RNHostView>
      <ShareFigure build={() => profileFigure(profile.samples, profile.distance)} />
    </>
  )
}

export function SkiDetails({
  item,
  items,
  hill,
  report,
  profile,
  select,
}: {
  item: SkiItem
  items: SkiItem[]
  hill: SkiHill
  report: RunReport | null
  profile?: Profile
  select(item: SkiItem): void
}) {
  const run = item.type === 'run' ? item.run : undefined
  const lift = item.type === 'lift' ? item.lift : undefined
  const related = connections(item, hill, new Map(items.map((i) => [i.id, i])))
  return (
    <>
      <FieldGroup.Section>
        <Text>{details(item)}</Text>
        {profile && <SkiChart profile={profile} routeKey={item.id} />}
        {run && (
          <Text>
            {'Average grade ' +
              run.averageGrade +
              '%' +
              (run.steepestGrade == null ? '' : ' · Steepest 100 m ' + run.steepestGrade + '%')}
          </Text>
        )}
        {run?.slow && <Text>Slow zone on the resort trail map</Text>}
        {run?.gladed && <Text>Gladed</Text>}
        {run?.groomed != null && <Text>{run.groomed ? 'Mapped as groomed' : 'Mapped as ungroomed'}</Text>}
        {run && !mostlyInside(item.points, hill.boundary) && <Text>Outside the ski area</Text>}
        {run && report && <Text>{'Resort report, ' + reportDate(report) + ' · ' + reportedState(run, report)}</Text>}
        {lift && !lift.runs.length && <Text>No runs mapped from the top</Text>}
        {lift?.rideMinutes != null && <Text>{lift.rideMinutes + ' min to the top'}</Text>}
        <FieldGroup.SectionFooter>
          <Text>Check signs at the hill for current closures.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {related.length > 0 && (
        <FieldGroup.Section title={run ? 'Lifts that reach this run' : 'Runs from the top'}>
          {related.map((other) => (
            <ListItem
              key={other.id}
              onPress={() => select(other)}
              supportingText={<Supporting>{details(other)}</Supporting>}
            >
              {other.title}
            </ListItem>
          ))}
        </FieldGroup.Section>
      )}
    </>
  )
}
