import { geometryError, snapVertex } from '@/lib/fieldNotes/geometry'
import { randomUUID } from 'expo-crypto'
import { useEffect, useState } from 'react'
import { Alert, AppState as Life } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import * as Sharing from 'expo-sharing'
import type { AppState } from '../storage/state'
import { deletePhoto, writeExport } from '../storage/expoStorage'
import { RoundMenu } from '../components/MapChrome'
import type { MapAction } from '@/lib/mapApps/controls'
import { Sheet } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import { Tracking } from '../location/Tracking'
import type { Fix } from '../location/useLocation'
import { boundsOf, validPoint } from './sheets'
import { acceptsFix, surveyId, description, labels, pointLimit, surveyData, type Kind, type Survey } from './survey'

export function useSurvey(
  fix: Fix | null,
  state: AppState | null,
  update: (edit: (s: AppState) => AppState) => Promise<void>,
) {
  const [snap, enable] = useState(false)
  const [vertex, select] = useState<number>()
  const [draft, set] = useState<Survey>()
  const [stopped, stop] = useState(false)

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
      d && acceptsFix(d.points, fix, time)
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
  function start(kind: Kind) {
    stop(false)
    select(undefined)
    set({ id: randomUUID(), kind, at: new Date().toISOString(), points: [] })
  }
  function add(p: [number, number]) {
    if (
      !draft ||
      draft.kind === 'track' ||
      !validPoint(p) ||
      (vertex === undefined && draft.points.length >= pointLimit)
    )
      return
    if (snap && state)
      p = snapVertex(p, [
        ...(state.surveys ?? []).filter((s) => surveyId(s) !== surveyId(draft)),
        ...state.observations.map((o) => ({ points: [o.coordinate] })),
      ])
    if (vertex !== undefined) {
      set({ ...draft, points: draft.points.map((v, i) => (i === vertex ? p : v)) })
      select(undefined)
      return
    }
    const last = draft.points.at(-1)
    if (last && last[0] === p[0] && last[1] === p[1]) return
    set({ ...draft, points: [...draft.points, p] })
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
      if (draft?.points.length) select(((vertex ?? -1) + 1) % draft.points.length)
    },
    removeVertex: () => {
      if (draft && vertex !== undefined) {
        set({ ...draft, points: draft.points.filter((_, i) => i !== vertex) })
        select(undefined)
      }
    },
    add,
    cancel,
    finish: () => set(undefined),
    pause: () => stop(true),
    undo: () => set((d) => (d ? { ...d, points: d.points.slice(0, -1) } : d)),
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
  if (s.kind === 'track')
    return tracking
      ? 'Recording · ' +
          s.points.length +
          ' fixes · ' +
          (s.points.length > 1 ? description(s) : 'Waiting for GPS within 25 m')
      : 'Track stopped · Save or discard'
  return s.points.length < 2
    ? 'Tap the map to add points · ' + labels[s.kind]
    : description(s) + ' · ' + s.points.length + ' points'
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
  async function share() {
    try {
      if (!(await Sharing.isAvailableAsync())) throw Error('Sharing unavailable.')
      const data = surveyData(items)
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
      <Tracking tracking={tracking} />
      {items.length ? (
        <FieldGroup.Section title="Saved on device">
          <ListItem onPress={() => void share()}>Share geometry as GeoJSON…</ListItem>
          {items.map((s) => (
            <ListItem
              key={surveyId(s)}
              supportingText={<Supporting>{labels[s.kind] + ' · ' + new Date(s.at).toLocaleString()}</Supporting>}
              onPress={() =>
                Alert.alert(description(s), 'Choose an action.', [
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
    </Sheet>
  )
}
