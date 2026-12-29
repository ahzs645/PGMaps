import * as Location from 'expo-location'
import { View, Text as Label } from 'react-native'
import { FieldGroup, ListItem, Text, RNHostView } from '@expo/ui'
import { Asset } from 'expo-asset'
import { File } from 'expo-file-system'
import { useRef, useState } from 'react'
import { Linking } from 'react-native'
import archive from '@/lib/library/bc-hikes.zip'
import {
  HIKE_FILTERS,
  HIKE_NOTICE,
  hikeFacts,
  hikeIdentity,
  saveHikes,
  type Hike,
  type HikeFilters,
} from '@/lib/library/hikes'
import { ui } from './HikeTools'
import { TrailEditor } from '@/lib/library/hooks/TrailEditor'
import { useHikes } from '@/lib/library/hooks/useHikes'
import { MAX_TITLE_LENGTH, MAX_NOTES_LENGTH, type LibraryContent } from '@/lib/library/model'
import {
  DRAFT_KINDS,
  draftLength,
  draftLimit,
  draftSeed,
  draftTrail,
  parseTrailPoint,
  pointLabel,
  setDraftPoint,
  type DraftKind,
} from '@/lib/library/trailDraft'
import type { LibraryStore } from '@/lib/library/store'
import type { LngLat } from '@/lib/routeTools/geometry'
import type { PersonalRates } from '@/lib/routeTools/profile'
import { Choice, Input } from '../field/Fields'
import { ProfileSummary } from '../components/ProfileSummary'
import { Supporting } from '../components/native/Supporting'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'

async function load() {
  const asset = await Asset.fromModule(archive).downloadAsync()
  if (!asset.localUri) throw Error('BC guide unavailable.')
  return new File(asset.localUri).bytes()
}
const noScrub = async () => {}
interface Props {
  store: LibraryStore
  run(job: () => Promise<string | void>): Promise<void>
  show(items: readonly LibraryContent[], title: string): void
  back(): void
  open(id: string): void
}
function useSave(run: Props['run']) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  function save(action: () => Promise<string>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    void run(action).finally(() => {
      pending.current = false
      setBusy(false)
    })
  }
  return { save, busy }
}

// The native sheet unmounts its children while the map is visible. Keep search
// and selection at LibrarySheet level so previewing a line keeps the result.
export const useFieldHikes = (active: boolean) => useHikes(load, active)
export function Hikes({
  state,
  mapBounds,
  store,
  run,
  back,
  show,
  open,
  rate,
  edit,
  openList,
}: Props & {
  mapBounds: () => Promise<number[] | undefined>
  state: ReturnType<typeof useFieldHikes>
  rate?: PersonalRates
  edit(item: LibraryContent): void
  openList(id: string): void
}) {
  const { guide, detail, rows, total, choices, includePlaces } = state
  const { busy, save } = useSave(run)
  const [reset, resetFields] = useState(0)
  const navigation = (
    <FieldGroup.Section>
      <ListItem testID="hikes-back" onPress={busy ? undefined : detail ? () => state.choose() : back}>
        {detail ? 'Results' : 'My trails'}
      </ListItem>
    </FieldGroup.Section>
  )
  if (!guide)
    return (
      <>
        {navigation}
        <FieldGroup.Section>
          <Text>{state.error || 'Loading BC hikes…'}</Text>
          {state.error ? <ListItem onPress={state.retry}>Try again</ListItem> : null}
        </FieldGroup.Section>
      </>
    )
  function keep(selection: Hike[]) {
    if (!guide) return
    save(async () => {
      const result = await saveHikes(store, guide, selection, includePlaces)
      if (selection.length === 1) open(result.items[0].id)
      else openList(result.list.id)
      return result.message
    })
  }
  if (detail) {
    const { h, places, profile, via, url } = detail
    const facts = hikeFacts(h, rate)
    return (
      <>
        {navigation}
        <FieldGroup.Section title={h.title}>
          <Text>{h.area + ' · ' + h.kind + ' · ' + h.shape}</Text>
          <ProfileSummary
            stats={facts.stats}
            chart={{
              routeKey: hikeIdentity(h),
              samples: profile,
              distance: h.metres,
              onScrub: noScrub,
              testID: 'hike-profile',
            }}
          />
          <Text>{facts.effort}</Text>
          <Text>{facts.grade + ' · ' + h.road + '% road'}</Text>
          {h.uphill ? <Text>Grouse Grind is uphill only. Do not descend the Grind.</Text> : null}
          {h.returnBy ? <Text>{'One way. Check the return via ' + h.returnBy + '.'}</Text> : null}
          <FieldGroup.SectionFooter>
            <Text>{'Elevation is a terrain estimate. ' + HIKE_NOTICE}</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <FieldGroup.Section>
          <Choice
            label="Include places"
            value={includePlaces ? 'places' : 'route'}
            options={[
              { value: 'places', label: 'Include start and places' },
              { value: 'route', label: 'Route only' },
            ]}
            change={(v) => state.setPlaces(v === 'places')}
          />
          <ListItem testID="hike-save" onPress={busy ? undefined : () => keep([h])}>
            {busy ? 'Saving…' : 'Save hike'}
          </ListItem>
          <ListItem testID="hike-preview" onPress={() => show(state.items, h.title)}>
            Show on map
          </ListItem>
          <ListItem
            onPress={
              !state.compare.includes(h) && state.compare.length >= 3
                ? undefined
                : () => {
                    state.compareToggle(h)
                    state.choose()
                  }
            }
          >
            {state.compare.includes(h) ? 'Remove from comparison' : 'Compare hike'}
          </ListItem>
          <ListItem
            testID="hike-copy"
            onPress={busy || h.uphill || !!h.returnBy ? undefined : () => edit(detail.items[0])}
          >
            Edit a copy
          </ListItem>
          <FieldGroup.SectionFooter>
            <Text>Save to export GPX or download an offline map. Map tiles are separate.</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
        <FieldGroup.Section title="Along the way">
          {places.map(([type, name, km], i) => (
            <ListItem
              key={i}
              supportingText={<Supporting>{type + (km == null ? '' : ' · ' + km + ' km')}</Supporting>}
              onPress={() => show([detail.items[i + 1]], name)}
            >
              {name}
            </ListItem>
          ))}
          {via.length ? <Text>{'Via ' + via.join(', ')}</Text> : null}
        </FieldGroup.Section>
        <FieldGroup.Section title={h.area}>
          {choices.length > 1 ? (
            <ListItem onPress={busy ? undefined : () => state.browse(h.slug)}>Browse area</ListItem>
          ) : null}
          {choices.length > 1 ? (
            <ListItem testID="hike-area" onPress={busy ? undefined : () => keep(choices)}>
              {'Save all ' + choices.length + ' hikes'}
            </ListItem>
          ) : null}
          <ListItem
            onPress={() =>
              void run(async () => {
                await Linking.openURL(url)
              })
            }
          >
            Area on Hiker Atlas
          </ListItem>
          <FieldGroup.SectionFooter>
            <Text>{guide.index.credit + ' · ' + guide.index.date + '\n' + guide.index.terrain}</Text>
          </FieldGroup.SectionFooter>
        </FieldGroup.Section>
      </>
    )
  }
  return (
    <>
      {navigation}
      {state.compare.length ? (
        <FieldGroup.Section title={'Compare hikes · ' + state.compare.length + ' of 3'}>
          <RNHostView matchContents={{ vertical: true }}>
            <View style={{ flexDirection: 'row', padding: 10, gap: 6, backgroundColor: '#f2f6ef' }}>
              {state.comparison.map(({ h, values }) => (
                <View key={hikeIdentity(h)} style={{ flex: 1 }}>
                  <Label
                    numberOfLines={3}
                    onPress={() => state.choose(h)}
                    style={{ color: '#1a473c', height: 64, fontWeight: '700' }}
                  >
                    {h.title}
                  </Label>
                  {values.map((v, i) => (
                    <Label key={i} style={{ color: '#203733', lineHeight: 24 }}>
                      {v}
                    </Label>
                  ))}
                  <Label onPress={() => state.compareToggle(h)} style={{ color: '#195d50', paddingVertical: 12 }}>
                    Remove
                  </Label>
                </View>
              ))}
            </View>
          </RNHostView>
          <ListItem
            onPress={() =>
              show(
                state.compare.map((h) => guide.detail(h).items[0]),
                'Comparison',
              )
            }
          >
            Show together on map
          </ListItem>
        </FieldGroup.Section>
      ) : null}
      <FieldGroup.Section title={state.area ?? 'Discover BC hikes'}>
        <ListItem
          onPress={() =>
            void state.locate(async () => {
              if (!(await Location.requestForegroundPermissionsAsync()).granted) return
              const p = await Location.getCurrentPositionAsync({})
              return [p.coords.longitude, p.coords.latitude]
            })
          }
        >
          Near me
        </ListItem>
        <ListItem onPress={() => void state.locate(mapBounds)}>Search this map</ListItem>
        {state.status ? <Text>{state.status}</Text> : null}
        <Input
          key={reset}
          id="hike-search"
          label="Hike, area, trailhead or Hiker Atlas link"
          initial={state.query}
          change={state.search}
        />
        {(Object.keys(HIKE_FILTERS) as (keyof HikeFilters)[]).map((k) => (
          <Choice
            key={k}
            label={'Hike ' + k}
            value={state.filters[k]}
            options={HIKE_FILTERS[k].map((label) => ({ value: label, label }))}
            change={(v) => state.filter(k, v)}
          />
        ))}
        <ListItem
          onPress={() => {
            state.browse()
            resetFields((v) => v + 1)
          }}
        >
          Reset all
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>{guide.areas.size + ' areas · ' + guide.index.date + ' · ' + guide.index.credit}</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <FieldGroup.Section title={total === 1 ? '1 hike' : total + ' hikes'}>
        {rows.map((h) => (
          <ListItem
            key={hikeIdentity(h)}
            leading={<RowIcon name={ROW_ICONS.trail} />}
            supportingText={<Supporting>{h.area + ' · ' + state.caption(h)}</Supporting>}
            trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
            onPress={() => state.choose(h)}
          >
            {h.title}
          </ListItem>
        ))}
        {!total ? <Text>Try another name or filter.</Text> : null}
        {total > rows.length ? (
          <ListItem onPress={state.more}>{'Show more · ' + rows.length + ' of ' + total}</ListItem>
        ) : null}
      </FieldGroup.Section>
    </>
  )
}

export type ManualSeed = ReturnType<typeof draftSeed>
export type DrawTrail = (points: LngLat[], single: boolean, done: (points: LngLat[]) => void) => void
export function ManualTrail({
  original,
  near,
  store,
  run,
  back,
  open,
  show,
  seed,
  remember,
  draw,
}: Props & {
  original?: LibraryContent
  near?: LngLat
  seed: ManualSeed
  remember(value: ManualSeed): void
  draw: DrawTrail
}) {
  const [kind, setKind] = useState<DraftKind>(seed.kind)
  const [points, setPoints] = useState(seed.points)
  const [redo, setRedo] = useState<LngLat[]>([])
  const [name, setName] = useState(seed.name)
  const [notes, setNotes] = useState(seed.notes)
  const [position, setPosition] = useState('')
  const [number, setNumber] = useState('')
  const [reset, resetFields] = useState(0)
  const { busy, save } = useSave(run)
  const single = kind === 'Viewpoint'
  const coords = parseTrailPoint(position)
  const point = points[Number(number) - 1]
  const draft = draftTrail(kind, points, name, notes, original)
  const length = draftLength(draft)
  const limit = draftLimit(kind)
  const updated = coords ? setDraftPoint(kind, points, coords, number) : points
  function change(next: LngLat[]) {
    setPoints(next)
    setRedo([])
    setNumber('')
    setPosition('')
    resetFields((v) => v + 1)
  }
  const options = DRAFT_KINDS.filter(
    (k) => points.length === 0 || (!original && points.length === 1) || single === (k === 'Viewpoint'),
  )
  const location = near ? setDraftPoint(kind, points, near, number) : points
  const snapshot = { kind, points, name, notes }
  return (
    <>
      <FieldGroup.Section title={original ? 'Edit a copy' : 'Create manually'}>
        <ListItem onPress={busy ? undefined : back}>Cancel</ListItem>
        <Choice
          label="Draw as"
          value={kind}
          options={options.map((label) => ({ value: label, label }))}
          change={(v) => {
            setKind(v as DraftKind)
            change(points)
          }}
        />
        <Input
          id="manual-name"
          label={single ? 'Viewpoint name' : 'Trail name'}
          initial={seed.name}
          change={setName}
          max={MAX_TITLE_LENGTH}
        />
        <Input
          id="manual-notes"
          label="Notes (optional)"
          initial={seed.notes}
          change={setNotes}
          max={MAX_NOTES_LENGTH}
          lines={3}
        />
        <FieldGroup.SectionFooter>
          <Text>
            {single
              ? 'Enter one point.'
              : 'Straight segments. Check the actual trail on a map. ' +
                (kind === 'Loop'
                  ? 'Enter at least three points. Saving closes the loop.'
                  : kind === 'Out and back'
                    ? 'Enter the outward path. Saving retraces it.'
                    : 'Enter at least two points.')}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <FieldGroup.Section
        key={reset}
        title={
          points.length +
          (points.length === 1 ? ' point' : ' points') +
          (length == null ? '' : ' · ' + (length / 1000).toFixed(2) + ' km')
        }
      >
        <ListItem
          testID="manual-map"
          onPress={() => {
            remember(snapshot)
            draw(points, single, (next) => {
              change(next)
              remember({ ...snapshot, points: next })
            })
          }}
        >
          {single ? 'Place on map' : points.length ? 'Edit on map' : 'Draw on map'}
        </ListItem>
        {points.length ? <Text>{'Last point · ' + pointLabel(points[points.length - 1])}</Text> : null}
        {!single && points.length ? (
          <Input id="manual-number" label="Point number (blank to append)" initial="" change={setNumber} />
        ) : null}
        {number ? <Text>{point ? pointLabel(point) : 'Enter a number from 1 to ' + points.length + '.'}</Text> : null}
        <Input id="manual-position" label="Latitude, longitude" initial="" change={setPosition} />
        {position && !coords ? <Text>Use decimal degrees, e.g. 53.91, -122.75.</Text> : null}
        <ListItem testID="manual-add" onPress={updated === points ? undefined : () => change(updated)}>
          {(single && points.length) || number ? 'Replace point' : 'Add point'}
        </ListItem>
        {near ? (
          <ListItem testID="manual-gps" onPress={location === points ? undefined : () => change(location)}>
            Use my location
          </ListItem>
        ) : null}
        {points.length ? (
          <ListItem
            onPress={() => {
              setRedo([points[points.length - 1], ...redo])
              setPoints(points.slice(0, -1))
            }}
          >
            Undo last point
          </ListItem>
        ) : null}
        {redo.length ? (
          <ListItem
            onPress={() => {
              setPoints([...points, redo[0]])
              setRedo(redo.slice(1))
            }}
          >
            Redo
          </ListItem>
        ) : null}
        {points.length > 1 ? <ListItem onPress={() => change([...points].reverse())}>Reverse path</ListItem> : null}
        {points.length >= limit && !single ? <Text>{'Point limit · ' + limit}</Text> : null}
      </FieldGroup.Section>
      {!single && points.length >= 2 ? (
        <TrailEditor
          ui={ui}
          store={store}
          points={points}
          kind={kind}
          name={name}
          notes={notes}
          original={original}
          number={number}
          run={run}
          change={change}
        />
      ) : null}
      <FieldGroup.Section>
        {draft ? (
          <ListItem
            onPress={() => {
              remember(snapshot)
              show([draft], name || kind)
            }}
          >
            Show on map
          </ListItem>
        ) : null}
        <ListItem
          testID="manual-save"
          onPress={
            !draft || !name.trim() || busy
              ? undefined
              : () =>
                  save(async () => {
                    const [result] = await store.save([draft], { dedupe: !original })
                    open(result.item.id)
                    return result.existing ? 'Already saved in your library.' : 'Saved ' + result.item.title + '.'
                  })
          }
        >
          {busy ? 'Saving…' : single ? 'Save viewpoint' : 'Save trail'}
        </ListItem>
      </FieldGroup.Section>
    </>
  )
}
