import { ShareFigure } from '../widgets/ShareFigure'
import { profileFigure } from '@/lib/mapApps/seriesFigure'
/**
 * Activity recording in the Measurements sheet: the activity and fix policy a recording starts with,
 * auto-pause, a statistics card with its graphs, and personal Munter rates (`docs/activity-recording.md`).
 * The numbers are `@/lib/activity`'s, the same as the web's.
 */
import { useEffect, useMemo, useState } from 'react'
import { Alert, View } from 'react-native'
import { requireNativeView, requireOptionalNativeModule } from 'expo'
import { FieldGroup, ListItem, Picker, RNHostView, Switch, Text } from '@expo/ui'
import { RECORDING_ACTIVITIES, type RecordingActivity } from '@/lib/activity/activities'
import { FIX_POLICIES, FIX_POLICY_IDS, fixPolicy, liveGapSeconds, type FixPolicyId } from '@/lib/activity/fixPolicy'
import { statsRows, formatClock, formatPace, formatTrackDistance, formatHeight } from '@/lib/activity/format'
import {
  acceptProposal,
  MUNTER_ACTIVITIES,
  proposeMunterRates,
  STANDARD_MUNTER_RATES,
  type CalibrationTrip,
  type MunterProposal,
} from '@/lib/activity/munterProfiles'
import type { ActivitySettings } from '@/lib/activity/settings'
import {
  FORK_DISTANCES,
  forkDistance,
  readWalkAlerts,
  TURN_BACK_MINUTES,
  walkAlertSummary,
  type WalkAlertSettings,
} from '@/lib/activity/walkAlerts'
import {
  activityStats,
  samplesFromFixes,
  type ActivitySample,
  type ActivitySpan,
  type ActivityStats,
  type DistanceUnits,
} from '@/lib/activity/trackStats'
import { BareRow } from '../components/native/BareRow'
import { SegmentedPicker } from '../components/native/SegmentedPicker'
import { Supporting } from '../components/native/Supporting'
import { useTheme } from '../components/theme'
import type { Survey } from '../field/survey'
import TrackGraphDOM from '../widgets/TrackGraphDOM'

// As the trail sheet: keep the sheet's pan out of chart touches where the dev client has the native view.
const nativeTouch = !!requireOptionalNativeModule('PGMapsProfileTouch')
/** Keeps a chart's drags from moving the sheet; the library's route profile uses it too. */
export const ProfileTouch = nativeTouch
  ? requireNativeView<React.ComponentProps<typeof View>>('PGMapsProfileTouch')
  : View

export type SaveActivitySettings = (patch: Partial<ActivitySettings>) => void

/** The activity, fix policy and auto-pause the next recording uses. */
export function RecordingSettings({
  settings,
  units = 'metric',
  save,
  locked,
}: {
  settings: ActivitySettings | undefined
  units?: DistanceUnits
  save: SaveActivitySettings
  /** A recording is running: it keeps the activity and policy it started with; a change is for the next. */
  locked: boolean
}) {
  const policy = fixPolicy(settings?.fixPolicy)
  return (
    <>
      <FieldGroup.Section title="Activity">
        <Picker
          testID="activity-picker"
          accessibilityLabel="Activity"
          selectedValue={settings?.activity ?? 'hike'}
          onValueChange={(activity: RecordingActivity) => save({ activity })}
        >
          {RECORDING_ACTIVITIES.map((a) => (
            <Picker.Item key={a.value} value={a.value} label={a.label} />
          ))}
        </Picker>
        <Switch
          testID="auto-pause-switch"
          label="Auto-pause"
          value={!!settings?.autoPause}
          onValueChange={(autoPause) => save({ autoPause })}
        />
        <FieldGroup.SectionFooter>
          <Text>
            {'Tracks are saved with their activity, for speeds and personal Munter rates. Auto-pause shows moving ' +
              'time first and marks a stop after 30 s standing still; it never cuts the track.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <FieldGroup.Section title="GPS fixes">
        <Picker
          testID="fix-policy-picker"
          accessibilityLabel="GPS fixes"
          selectedValue={policy.id}
          onValueChange={(id: FixPolicyId) => save({ fixPolicy: id })}
        >
          {FIX_POLICY_IDS.map((id) => (
            <Picker.Item key={id} value={id} label={FIX_POLICIES[id].label} />
          ))}
        </Picker>
        <FieldGroup.SectionFooter>
          <Text testID="fix-policy-summary">
            {policy.summary + (locked ? ' A running recording keeps the activity and GPS fixes it started with.' : '')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <WalkAlertsSection settings={settings?.walkAlerts} units={units} save={save} />
    </>
  )
}

/** What the phone buzzes for on a background track; a change reaches a running recording too. */
export function WalkAlertsSection({
  settings,
  units,
  save,
}: {
  settings: WalkAlertSettings | undefined
  units: DistanceUnits
  save: SaveActivitySettings
}) {
  const choose = (patch: { [K in keyof WalkAlertSettings]?: unknown }) =>
    save({ walkAlerts: readWalkAlerts({ ...settings, ...patch }) })
  return (
    <FieldGroup.Section title="Walk alerts">
      <Picker
        testID="fork-alert-picker"
        accessibilityLabel="Fork ahead"
        selectedValue={String(forkDistance(settings) || 'off')}
        onValueChange={(value: string) => choose({ fork: value === 'off' ? false : Number(value) })}
      >
        {FORK_DISTANCES.map((metres) => (
          <Picker.Item key={metres} value={String(metres)} label={'Fork ahead: ' + metres + ' m before'} />
        ))}
        <Picker.Item value="off" label="Fork ahead: off" />
      </Picker>
      <Switch
        testID="halfway-alert-switch"
        label="Halfway on a planned walk"
        value={settings?.halfway !== false}
        onValueChange={(on) => choose({ halfway: on ? undefined : false })}
      />
      <Picker
        testID="turn-back-picker"
        accessibilityLabel="Turn back"
        selectedValue={String(settings?.turnBack ?? 'off')}
        onValueChange={(value: string) => choose({ turnBack: value === 'off' ? undefined : Number(value) })}
      >
        <Picker.Item value="off" label="Turn back: off" />
        {TURN_BACK_MINUTES.map((minutes) => (
          <Picker.Item key={minutes} value={String(minutes)} label={'Turn back: after ' + minutes + ' min'} />
        ))}
      </Picker>
      <Switch
        testID="split-alert-switch"
        label={units === 'imperial' ? 'Every mile' : 'Every kilometre'}
        value={!!settings?.split}
        onValueChange={(on) => choose({ split: on || undefined })}
      />
      <FieldGroup.SectionFooter>
        <Text testID="walk-alert-summary">
          {walkAlertSummary(settings, units) + ' The phone buzzes with the screen locked, on background tracks only.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

/** The time, every `seconds` while `active`, so a running recording's clocks tick between fixes. */
export function useNow(active: boolean, seconds = 1) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setNow(Date.now()), seconds * 1000)
    return () => clearInterval(timer)
  }, [active, seconds])
  return now
}

/** Statistics for samples recorded in spans, kept steady between renders of the same input. */
export function useActivityStats(
  input: { samples: readonly ActivitySample[]; spans: readonly ActivitySpan[] } | null,
  activity: RecordingActivity | undefined,
  units: DistanceUnits,
  policy: FixPolicyId | undefined,
  now: number,
  barometric = false,
) {
  return useMemo(
    () =>
      input
        ? activityStats(input.samples, input.spans, {
            activity,
            units,
            now,
            barometric,
            liveGapS: liveGapSeconds(fixPolicy(policy)),
          })
        : null,
    [input, activity, units, policy, now, barometric],
  )
}

/** Statistics of a saved or imported track, or null when its fixes carry no times. */
export function savedTrackStats(s: Survey, units: DistanceUnits) {
  const read = s.kind === 'track' ? samplesFromFixes(s.points, s.fixes) : null
  return read
    ? activityStats(read.samples, read.spans, { activity: s.activity, units, barometric: s.barometric })
    : null
}

/** A statistics card: rows, splits on request and the two graphs. `id` prefixes every testID. */
export function ActivityStatsSection({
  id,
  title,
  stats,
  autoPause,
  footer,
}: {
  id: string
  title: string
  stats: ActivityStats
  autoPause: boolean
  footer?: string
}) {
  const [splits, showSplits] = useState(false)
  const rows = statsRows(stats, autoPause)
  const u = stats.units
  return (
    <FieldGroup.Section title={title}>
      {autoPause && stats.paused ? <Text testID={id + '-auto-paused'}>Auto-paused · not moving</Text> : null}
      {rows.map(([label, value]) => (
        <ListItem
          key={label}
          testID={
            id +
            '-' +
            label
              .toLowerCase()
              .replace(/[^a-z]+/g, '-')
              .replace(/-$/, '')
          }
          trailing={<Supporting>{value}</Supporting>}
        >
          {label}
        </ListItem>
      ))}
      <TrackGraphs id={id} stats={stats} />
      {stats.splits.length ? (
        <ListItem testID={id + '-splits'} onPress={() => showSplits(!splits)}>
          {(splits ? 'Hide ' : 'Show ') + (u === 'imperial' ? 'mile' : 'kilometre') + ' splits'}
        </ListItem>
      ) : null}
      {splits
        ? stats.splits.map((s) => (
            <ListItem
              key={s.index}
              testID={id + '-split-' + s.index}
              supportingText={
                <Supporting>
                  {formatClock(s.movingMs) +
                    ' moving · +' +
                    formatHeight(s.ascentM, u) +
                    ' −' +
                    formatHeight(s.descentM, u)}
                </Supporting>
              }
              trailing={<Supporting>{formatPace(s.pace, u)}</Supporting>}
            >
              {s.partial
                ? 'Last ' + formatTrackDistance(s.distanceM, u)
                : (u === 'imperial' ? 'Mile ' : 'Km ') + s.index}
            </ListItem>
          ))
        : null}
      <FieldGroup.SectionFooter>
        <Text>
          {(footer ? footer + ' ' : '') +
            (stats.elevation.source === 'gps'
              ? 'Climb is GPS altitude, smoothed and counted in steps of ' +
                stats.elevation.noiseM +
                ' m; a phone without a barometer reads it less well than distance.'
              : stats.elevation.source === 'barometer'
                ? 'Climb is from the phone’s barometer, set to sea level by its GPS and counted in steps of ' +
                  stats.elevation.noiseM +
                  ' m.'
                : stats.elevation.source
                  ? 'Climb is from the terrain model along the track.'
                  : 'This track has no elevations, so no climb.') +
            (stats.rejected ? ' ' + stats.rejected + ' GPS jumps left out.' : '')}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

const graphKinds = [
  { value: 'elevation', label: 'Elevation' },
  { value: 'speed', label: 'Speed' },
] as const

function TrackGraphs({ id, stats }: { id: string; stats: ActivityStats }) {
  const theme = useTheme()
  const hasElevation = stats.series.elevation.length >= 2
  const [kind, setKind] = useState<'elevation' | 'speed'>(hasElevation ? 'elevation' : 'speed')
  const shown = kind === 'elevation' && !hasElevation ? 'speed' : kind
  const values = shown === 'elevation' ? stats.series.elevation : stats.series.speed
  const span = shown === 'elevation' ? stats.distanceM : stats.elapsedMs
  if (values.length < 2 || !(span > 0)) return null
  return (
    <>
      {hasElevation ? (
        <BareRow>
          <SegmentedPicker<'elevation' | 'speed'>
            testID={id + '-graph-kind'}
            label="Graph"
            options={graphKinds}
            value={shown}
            onChange={setKind}
          />
        </BareRow>
      ) : null}
      <>
        <RNHostView matchContents={{ vertical: true }}>
          <ProfileTouch style={{ height: 146 }} collapsable={false} testID={id + '-graph'}>
            <TrackGraphDOM
              values={values}
              span={span}
              x={shown === 'elevation' ? 'distance' : 'time'}
              quantity={shown}
              units={stats.units}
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
        <ShareFigure build={() => profileFigure(values, span, shown)} />
      </>
    </>
  )
}

const confidenceText = { low: 'low confidence', medium: 'medium confidence', high: 'high confidence' }

/** Personal Munter rates measured on saved tracks: proposed, accepted or set back to the standard. */
export function MunterRatesSection({
  surveys,
  settings,
  save,
}: {
  surveys: readonly Survey[]
  settings: ActivitySettings | undefined
  save: SaveActivitySettings
}) {
  const proposals = useMemo(() => {
    const trips: CalibrationTrip[] = []
    for (const s of surveys) {
      if (s.kind !== 'track' || !s.activity) continue
      const stats = savedTrackStats(s, 'metric')
      // A recording's legs are saved as `<id>` and `<id>-<time>`.
      if (stats) trips.push({ key: (s.id ?? s.at).slice(0, 36), activity: s.activity, stats })
    }
    return new Map<string, MunterProposal>(proposeMunterRates(trips).map((p) => [p.activity, p]))
  }, [surveys])
  const accepted = settings?.munter ?? {}
  const rows = MUNTER_ACTIVITIES.filter((a) => proposals.has(a.value) || accepted[a.value])
  return (
    <FieldGroup.Section title="Personal Munter rates">
      {rows.map(({ value, label }) => {
        const proposal = proposals.get(value)
        const mine = accepted[value]
        const standard = STANDARD_MUNTER_RATES[value]
        const detail = [
          'Standard ' + standard,
          mine ? 'yours ' + mine.rate + ' (' + mine.trips + ' trips)' : null,
          proposal && (!mine || Math.abs(proposal.rate - mine.rate) >= 0.05)
            ? 'measured ' +
              proposal.rate.toFixed(1) +
              ' from ' +
              proposal.trips +
              (proposal.trips === 1 ? ' trip, ' : ' trips, ') +
              confidenceText[proposal.confidence]
            : null,
        ]
          .filter(Boolean)
          .join(' · ')
        return (
          <ListItem
            key={value}
            testID={'munter-' + value}
            supportingText={<Supporting>{detail}</Supporting>}
            onPress={() => {
              const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = []
              if (proposal && (!mine || Math.abs(proposal.rate - mine.rate) >= 0.05))
                buttons.push({
                  text: 'Use ' + proposal.rate.toFixed(1),
                  onPress: () =>
                    save({
                      munter: { ...accepted, [value]: acceptProposal(proposal, new Date().toISOString()) },
                    }),
                })
              if (mine)
                buttons.push({
                  text: 'Back to standard ' + standard,
                  style: 'destructive',
                  onPress: () => {
                    const rest = { ...accepted }
                    delete rest[value]
                    save({ munter: rest })
                  },
                })
              buttons.push({ text: 'Cancel', style: 'cancel' })
              Alert.alert(
                label,
                (proposal
                  ? 'Your saved tracks give ' +
                    proposal.rate.toFixed(1) +
                    ' Munter units an hour of moving time' +
                    (proposal.uphill ? ', ' + proposal.uphill.rate.toFixed(1) + ' uphill' : '') +
                    (proposal.flat ? ', ' + proposal.flat.rate.toFixed(1) + ' on the flat' : '') +
                    (proposal.downhill ? ', ' + proposal.downhill.rate.toFixed(1) + ' downhill' : '') +
                    '. '
                  : '') +
                  'The standard rate is ' +
                  standard +
                  '. Travel times use your rate only after you choose it.',
                buttons,
              )
            }}
          >
            {label}
          </ListItem>
        )
      })}
      <FieldGroup.SectionFooter>
        <Text>
          {(rows.length ? '' : 'No saved track qualifies yet. ') +
            'Record hikes, ski tours or snowshoe trips of at least 30 minutes moving with the activity set. ' +
            'A rate is units an hour: a kilometre, 100 m of climbing or 200 m of descent each count one. ' +
            'Breaks are left out, as the Munter method leaves them out.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
