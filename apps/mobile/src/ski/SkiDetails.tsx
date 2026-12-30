import { useSyncExternalStore } from 'react'
import { FieldGroup, ListItem, Text } from '@expo/ui'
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
import { ProfileSummary } from '../components/ProfileSummary'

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

/** A profile for the shared summary. Black, the colour of an advanced run, cannot be seen on a dark sheet. */
export function useSkiChart(profile: Profile | undefined, routeKey: string) {
  const theme = useTheme()
  if (!profile) return
  const { samples, distance, cursor, color } = profile
  const seen = theme.dark && color === ratingColor('advanced') ? theme.tint : color
  return { routeKey, samples, distance, onScrub: cursor.move, color: seen, testID: 'ski-profile' }
}

/** The figures the website's card leads with (`SkiItemDetail.tsx`). */
function figures(item: SkiItem): [string, string][] {
  if (item.type === 'run') {
    const { lengthM, dropM, averageGrade, steepestGrade } = item.run
    return [
      ['Length', metres(lengthM)],
      ['Drop', rise(dropM)],
      ['Average', averageGrade + '%'],
      ...(steepestGrade == null ? [] : [['Steepest', steepestGrade + '%'] as [string, string]]),
    ]
  }
  if (item.type === 'lift')
    return [
      ['Length', metres(item.lift.lengthM)],
      ['Climb', rise(item.lift.topM - item.lift.bottomM)],
    ]
  return []
}

export function SkiDetails({
  item,
  items,
  hill,
  report,
  profile,
  select,
  fallLine,
}: {
  item: SkiItem
  items: SkiItem[]
  hill: SkiHill
  report: RunReport | null
  profile?: Profile
  select(item: SkiItem): void
  fallLine?(): void
}) {
  const run = item.type === 'run' ? item.run : undefined
  const lift = item.type === 'lift' ? item.lift : undefined
  const stats = figures(item)
  const chart = useSkiChart(profile, item.id)
  const related = connections(item, hill, new Map(items.map((i) => [i.id, i])))
  return (
    <>
      <FieldGroup.Section>
        <ProfileSummary subtitle={stats.length ? item.subtitle : details(item)} stats={stats} chart={chart} />
        {run?.slow && <Text>Slow zone on the resort trail map</Text>}
        {run?.gladed && <Text>Gladed</Text>}
        {run?.groomed != null && <Text>{run.groomed ? 'Mapped as groomed' : 'Mapped as ungroomed'}</Text>}
        {run && !mostlyInside(item.points, hill.boundary) && <Text>Outside the ski area</Text>}
        {run && report && <Text>{'Resort report, ' + reportDate(report) + ' · ' + reportedState(run, report)}</Text>}
        {lift && !lift.runs.length && <Text>No runs mapped from the top</Text>}
        {lift?.rideMinutes != null && <Text>{lift.rideMinutes + ' min to the top'}</Text>}
        {run && fallLine && (
          <ListItem
            testID="ski-run-fall-line"
            onPress={fallLine}
            supportingText={<Supporting>Online terrain view</Supporting>}
          >
            Explore fall line
          </ListItem>
        )}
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
