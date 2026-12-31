import { geometryError } from '@/lib/fieldNotes/geometry'
import { cycleVertex, placeVertex } from '@/lib/fieldNotes/drawing'
import { removeSketchVertex } from '@/lib/geo/mapSketch'
import { randomUUID } from 'expo-crypto'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, AppState as Life } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import * as Sharing from 'expo-sharing'
import type { AppState } from '../storage/state'
import { deletePhoto, writeExport } from '../storage/expoStorage'
import { RoundMenu } from '../components/MapChrome'
import type { MapAction } from '@/lib/mapApps/controls'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { SharePrivacySection, privateTrack, useSharePrivacy } from '../library/SharePrivacy'
import { Tracking } from '../location/Tracking'
import type { Fix } from '../location/useLocation'
import { boundsOf } from './sheets'
import { acceptsFix, surveyId, description, labels, pointLimit, surveyData, type Kind, type Survey } from './survey'
import { gpx } from '@/lib/fieldNotes/interchange'
import { fixPolicy } from '@/lib/activity/fixPolicy'
import { formatClock } from '@/lib/activity/format'
import { withActivitySettings, type ActivitySettings } from '@/lib/activity/settings'
import { activityStats, samplesFromFixes, type DistanceUnits } from '@/lib/activity/trackStats'
import {
  ActivityStatsSection,
  MunterRatesSection,
  RecordingSettings,
  savedTrackStats,
  useActivityStats,
  useNow,
} from '../location/ActivityPanel'

export function useSurvey(
  fix: Fix | null,
  state: AppState | null,
  update: (edit: (s: AppState) => AppState) => Promise<void>,
) {
  const [snap, enable] = useState(false)
  const [vertex, select] = useState<number>()
  const [draft, set] = useState<Survey>()
  const [stopped, stop] = useState(false)
  // A recording keeps the fix policy it started with.
  const policy = useRef(fixPolicy(state?.activity?.fixPolicy))

  const recording = draft?.kind === 'track' && !stopped
  useEffect(() => {
    if (!recording) return
    const sub = Life.addEventListener('change', (s) => {
      if (s === 'background') stop(true)
    })
    return () => sub.remove()
  }, [recording])
  useEffect(() => {
    if (!recording || !fix) return
    const time = Date.now()
    set((d) =>
      d && acceptsFix(d.points, fix, time, policy.current)
        ? {
            ...d,
            points: [...d.points, [fix.lon, fix.lat]],
            fixes: [
              ...(d.fixes ?? []),
              {
                time: new Date(fix.at).toISOString(),
                accuracyM: fix.accuracyM ?? undefined,
                elevationM: fix.altitudeM,
              },
            ],
          }
        : d,
    )
  }, [recording, fix])
  function start(kind: Kind, points: Survey['points'] = []) {
    stop(false)
    select(undefined)
    policy.current = fixPolicy(state?.activity?.fixPolicy)
    set({
      id: randomUUID(),
      kind,
      at: new Date().toISOString(),
      points,
      ...(kind === 'track' ? { activity: state?.activity?.activity ?? 'hike' } : {}),
    })
  }
  function add(p: [number, number]) {
    if (!draft) return
    const targets =
      snap && state
        ? [
            ...(state.surveys ?? []).filter((s) => surveyId(s) !== surveyId(draft)),
            ...state.observations.map((o) => ({ points: [o.coordinate] })),
          ]
        : undefined
    const edit = placeVertex(draft, p, vertex, targets)
    if (!edit) return
    set({ ...draft, points: edit.points })
    select(undefined)
  }
  function remove(vertex?: number) {
    set((d) => (d && d.kind !== 'track' ? { ...d, points: removeSketchVertex(d.points, vertex) } : d))
    select(undefined)
  }
  function cancel() {
    if (!draft?.points.length) set(undefined)
    else
      Alert.alert('Discard this measurement?', 'The unsaved points will be lost.', [
        { text: 'Keep', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => set(undefined) },
      ])
  }
  return {
    draft,
    recording,
    settings: state?.activity,
    units: (state?.scale?.unit === 'imperial' ? 'imperial' : 'metric') as DistanceUnits,
    saveSettings: (patch: Partial<ActivitySettings>) =>
      void update((s) => ({ ...s, activity: withActivitySettings(s.activity, patch) })).catch((e) =>
        Alert.alert('Could not save the setting', String(e)),
      ),

    start,
    vertex,
    snap,
    enable,
    error: draft ? geometryError(draft) : undefined,
    edit: (s: Survey) => {
      if (s.kind !== 'track') {
        set(s)
        select(0)
      }
    },
    next: () => {
      if (draft) select(cycleVertex(draft.points, vertex))
    },
    removeVertex: () => remove(vertex),
    add,
    cancel,
    finish: () => set(undefined),
    pause: () => stop(true),
    undo: () => remove(),
    remove: async (item: Survey) => {
      try {
        await update((s) => ({ ...s, surveys: s.surveys?.filter((row) => surveyId(row) !== surveyId(item)) }))
        if (item.photo) deletePhoto(item.photo)
        for (const p of item.morePhotos ?? []) deletePhoto(p.photo)
      } catch (e) {
        Alert.alert('Could not remove measurement', String(e))
      }
    },
  }
}
export function surveyHint(s: Survey, tracking: boolean) {
  if (s.points.length >= pointLimit) return 'Point limit reached · Save or discard'
  if (s.kind === 'track') {
    if (!tracking) return 'Track stopped · Save or discard'
    const read = samplesFromFixes(s.points, s.fixes)
    const moving = read
      ? activityStats(read.samples, [{ started: read.spans[0].started, ended: null }], {
          activity: s.activity,
          now: Date.now(),
          seriesCount: 0,
        }).movingMs
      : 0
    return (
      'Recording · ' +
      s.points.length +
      ' fixes · ' +
      (s.points.length > 1 ? description(s) : 'Waiting for GPS') +
      (moving >= 60_000 ? ' · ' + formatClock(moving) + ' moving' : '')
    )
  }
  return s.points.length < 2
    ? 'Tap the map to add points · ' + labels[s.kind]
    : description(s, 'drawing') + ' · ' + s.points.length + ' points'
}
export function MeasureMenu({
  tools,
  create,
  advanced,
  tracking,
}: {
  tools: ReturnType<typeof useSurvey>
  create(action: MapAction): void
  advanced(): void
  tracking: boolean
}) {
  return (
    <RoundMenu
      symbol="measure"
      id="measure-menu"
      title="Measurements"
      actions={[
        { id: 'draw-line', label: 'Draw a line', icon: 'line', onPress: () => create('line') },
        { id: 'draw-area', label: 'Draw a polygon', icon: 'polygon', onPress: () => create('polygon') },
        {
          id: 'snap-vertices',
          label: 'Snap to vertices (5 m)',
          selected: tools.snap,
          onPress: () => tools.enable(!tools.snap),
        },
        {
          id: 'measure-options',
          label: tracking ? 'Manage GPS track' : 'GPS and saved measurements',
          icon: 'settings',
          onPress: advanced,
        },
      ]}
    />
  )
}

export function SurveyTools({
  visible,
  close,
  tools,
  items,
  fit,
  canTrack,
  tracking,
}: {
  tracking: React.ComponentProps<typeof Tracking>['tracking']
  visible: boolean
  close: () => void
  tools: ReturnType<typeof useSurvey>
  items: Survey[]
  fit: (bounds: ReturnType<typeof boundsOf>) => void
  canTrack: boolean
}) {
  function begin(k: Kind) {
    tools.start(k)
    close()
  }
  const { privacy } = useSharePrivacy()
  const [shown, show] = useState<string>()
  const selected = items.find((s) => surveyId(s) === shown && s.kind === 'track')
  const selectedStats = useMemo(
    () => (selected ? savedTrackStats(selected, tools.units) : null),
    [selected, tools.units],
  )
  const draft = tools.draft?.kind === 'track' ? tools.draft : undefined
  const now = useNow(visible && tools.recording)
  const live = useMemo(() => {
    const read = draft ? samplesFromFixes(draft.points, draft.fixes) : null
    if (!draft || !read) return null
    const started = Math.min(Date.parse(draft.at), read.samples[0].t)
    return { samples: read.samples, spans: [{ started, ended: tools.recording ? null : read.samples.at(-1)!.t }] }
  }, [draft, tools.recording])
  const liveStats = useActivityStats(live, draft?.activity, tools.units, tools.settings?.fixPolicy, now)
  async function shareTrack(full: Survey) {
    try {
      const s = privateTrack(full, privacy)
      if (!(await Sharing.isAvailableAsync())) throw Error('Sharing unavailable.')
      const name = (s.title || 'Track').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60)
      const file = await writeExport(
        name + '-' + Date.now() + '.gpx',
        gpx([
          {
            id: surveyId(s),
            at: s.at,
            kind: 'track',
            points: s.points,
            fixes: s.fixes,
            note: s.note ?? '',
            title: s.title,
          },
        ]),
      )
      await Sharing.shareAsync(file, { mimeType: 'application/gpx+xml', dialogTitle: 'Share track as GPX' })
    } catch (e) {
      Alert.alert('Could not share', String(e))
    }
  }
  async function share() {
    try {
      if (!(await Sharing.isAvailableAsync())) throw Error('Sharing unavailable.')
      const data = surveyData(
        items.flatMap((s) => {
          try {
            return [privateTrack(s, privacy)]
          } catch {
            // Too short to trim: the other measurements still go.
            return []
          }
        }),
      )
      data.features = data.features.filter((f) => !f.properties?.decoration)
      const file = await writeExport('Measurements.geojson', JSON.stringify(data))
      await Sharing.shareAsync(file, { mimeType: 'application/geo+json', dialogTitle: 'Share saved measurements' })
    } catch (e) {
      Alert.alert('Could not share', String(e))
    }
  }
  return (
    <Sheet visible={visible} title="Measurements" onClose={close}>
      <FieldGroup.Section>
        <ListItem testID="record-track" onPress={canTrack && !tracking.session ? () => begin('track') : undefined}>
          Record a GPS track
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>
            {(canTrack ? '' : 'Allow location access for tracks. ') +
              'This track stops in the background. Use the separate background option below to record with the screen locked.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      {draft && liveStats && liveStats.fixes > 0 ? (
        <ActivityStatsSection
          id="track-stats"
          title="This track"
          stats={liveStats}
          autoPause={!!tools.settings?.autoPause}
        />
      ) : null}
      <RecordingSettings
        settings={tools.settings}
        units={tools.units}
        save={tools.saveSettings}
        locked={!!draft || (!!tracking.session && !tracking.session.stopped)}
      />
      <Tracking tracking={tracking} settings={tools.settings} units={tools.units} />
      {selected && selectedStats ? (
        <>
          <ActivityStatsSection
            id="saved-track-stats"
            title={(selected.title || 'Saved track') + ' · ' + new Date(selected.at).toLocaleDateString()}
            stats={selectedStats}
            autoPause={!!tools.settings?.autoPause}
          />
          <FieldGroup.Section>
            <ListItem testID="share-track-gpx" onPress={() => void shareTrack(selected)}>
              Share track as GPX…
            </ListItem>
            <ListItem testID="close-track-stats" onPress={() => show(undefined)}>
              Close statistics
            </ListItem>
            <FieldGroup.SectionFooter>
              <Text>GPX keeps each fix's position, time and GPS altitude.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <SharePrivacySection id="track" lines="tracks" />
        </>
      ) : null}
      {items.length ? (
        <FieldGroup.Section title="Saved on device">
          <ListItem onPress={() => void share()}>Share geometry as GeoJSON…</ListItem>
          {items.map((s) => (
            <ListItem
              key={surveyId(s)}
              testID={'saved-' + surveyId(s)}
              supportingText={<Supporting>{labels[s.kind] + ' · ' + new Date(s.at).toLocaleString()}</Supporting>}
              onPress={() =>
                Alert.alert(description(s), 'Choose an action.', [
                  ...(s.kind === 'track' && s.fixes?.some((f) => f.time)
                    ? [{ text: 'Statistics and graph', onPress: () => show(surveyId(s)) }]
                    : []),
                  {
                    text: 'Show on map',
                    onPress: () => {
                      close()
                      fit(boundsOf(s.points))
                    },
                  },
                  { text: 'Delete', style: 'destructive', onPress: () => void tools.remove(s) },
                  { text: 'Cancel', style: 'cancel' },
                ])
              }
            >
              {description(s)}
            </ListItem>
          ))}
        </FieldGroup.Section>
      ) : null}
      {items.some((s) => s.kind === 'track' && s.activity) || tools.settings?.munter ? (
        <MunterRatesSection surveys={items} settings={tools.settings} save={tools.saveSettings} />
      ) : null}
    </Sheet>
  )
}
