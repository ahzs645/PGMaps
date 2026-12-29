import { draftSeed } from '@/lib/library/trailDraft'
import type { useTracking } from '../location/Tracking'
import { FieldHikeTools } from './HikeTools'
import { Hikes, ManualTrail, useFieldHikes, type ManualSeed, type DrawTrail } from './Hikes'
import { Trails, TrailActions } from './Trails'
import {
  hasTrails,
  isViewpoint,
  toggleViewpointTags,
  trailCoverage,
  restrictedReturn,
  trailPlaces,
  trailSummary,
  VIEWPOINT,
} from '@/lib/library/trailItems'
import { FieldGroup, ListItem, Picker, Text } from '@expo/ui'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert } from 'react-native'
import { formatDuration } from '@pgmaps/geo-toolkit/calculations/travel-time'
import { describeImport, planListImport } from '@/lib/library/share'
import { estimatedStats, itemLine, itemStats, type ItemStats } from '@/lib/library/stats'
import { openMeteoSampler, sampleLineElevation, type SampledLine } from '@/lib/routeTools/elevation'
import { evenElevations, type PersonalRates } from '@/lib/routeTools/profile'
import {
  LIBRARY_KINDS,
  LIBRARY_KIND_LABELS,
  itemLabel,
  listItems,
  normaliseContent,
  visitSummary,
  type LibraryContent,
  type LibraryItem,
  type LibraryKind,
  type LibraryList,
  type LibraryRecords,
} from '@/lib/library/model'
import { LIBRARY_SORT_LABELS, queryItems, type LibrarySort } from '@/lib/library/query'
import type { LibraryStore } from '@/lib/library/store'
import { Input } from '../field/Fields'
import { haptic } from '../components/haptics'
import { DangerButton } from '../components/native/DangerButton'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Sheet, useSheetSearch } from '../components/native/Sheet'
import { Supporting } from '../components/native/Supporting'
import type { Area } from '../offline/area'
import { listPoints, savedTripMap, tripMapDownload } from '../offline/tripMap'
import type { useDownloads } from '../offline/useDownloads'
import { streetsAround } from '@/lib/trips/offline'
import {
  exportLibraryGpx,
  exportLibraryGeoJson,
  pickLibraryFile,
  readLibraryAddress,
  shareLibraryFile,
  shareLibraryList,
  type PendingImport,
} from './actions'
import { libraryMapData, type LibraryMapData } from './mapData'
import { SharePrivacySection, useSharePrivacy } from './SharePrivacy'
import { isPrivate } from '@/lib/share/privacy'
import { CheckInHere, JournalSection } from './Journal'
import { useLibrary } from './useLibrary'
import { ProfileSummary } from '../components/ProfileSummary'
import { useTheme } from '../components/theme'

type View =
  | { screen: 'hikes' }
  | { screen: 'manual'; original?: LibraryContent; seed: ManualSeed }
  | { screen: 'home' }
  | { screen: 'item'; id: string }
  | { screen: 'list'; id: string }
  | { screen: 'import' }

type Downloads = Pick<ReturnType<typeof useDownloads>, 'areas' | 'start' | 'progress' | 'jobName' | 'cancel'>

interface Props {
  tracking: ReturnType<typeof useTracking>
  drawTrail: DrawTrail
  trails: boolean
  setTrails(value: boolean): void
  visible: boolean
  onClose(): void
  /** `[lng, lat]` of the phone, for the Nearest sort. */
  mapBounds: () => Promise<number[] | undefined>
  near?: [number, number]
  /** A shared list from the inbox, waiting for its preview. */
  pending: PendingImport | null
  onPendingDone(): void
  onShow(data: LibraryMapData): void
  notify(text: string): void
  downloads: Downloads
  /** Opens a saved street area with the list drawn on it, network or not. */
  onOpenSaved(area: Area, shown: LibraryMapData): Promise<void>
  /** Personal Munter rates the person accepted (`personalRateOptions`), for every travel time shown. */
  rate?: PersonalRates
}

const ALL = '*'
const TOP = '-'

export function describeItem(
  item: Pick<LibraryItem, 'kind' | 'geometry' | 'tags' | 'visits'>,
  rate?: PersonalRates,
): string {
  const parts: string[] = [LIBRARY_KIND_LABELS[item.kind]]
  const stats = itemStats(item, 'hike', { rate })
  if (stats) {
    parts.push((stats.lengthMetres / 1000).toFixed(stats.lengthMetres < 10_000 ? 2 : 1) + ' km')
    if (stats.gainMetres !== null) parts.push('↑ ' + Math.round(stats.gainMetres) + ' m')
    const time = stats.heights === 'none' ? '' : formatDuration(stats.hours)
    if (time) parts.push(time + (stats.heights === 'none' ? ' on the flat' : ''))
  }
  if (item.tags.length) parts.push(item.tags.join(', '))
  if (item.visits?.length) parts.push(visitSummary(item.visits))
  return parts.join(' · ')
}

/**
 * The library on the phone (README, "Library"): folders, lists, search, kind filter and sort;
 * an item's and a list's own page; sharing a list as a copy; and the preview of a list that came
 * in. Nothing here is a gate: an incoming list can be shown on the map without saving it.
 */
export function LibrarySheet(props: Props) {
  const { store, records, error } = useLibrary(props.visible)
  const [view, setView] = useState<View>({ screen: 'home' })
  const [loading, setLoading] = useState(false)
  const request = useRef(0)
  const [picked, setPicked] = useState<PendingImport | null>(null)
  const incoming = picked ?? props.pending
  // A list that comes in opens its preview (adjusting state while rendering, not in an effect).
  const [seenPending, setSeenPending] = useState(props.pending)
  if (props.pending !== seenPending) {
    setSeenPending(props.pending)
    if (props.pending) setView({ screen: 'import' })
  }
  const run = async (job: () => Promise<string | void>) => {
    try {
      const message = await job()
      if (message) props.notify(message)
    } catch (e) {
      haptic.refused()
      Alert.alert('Library', (e as Error).message)
    }
  }
  const hikes = useFieldHikes(view.screen === 'hikes')
  const back = () => setView({ screen: 'home' })
  const show = (items: readonly LibraryContent[], title: string) => {
    props.onShow(libraryMapData(items, title))
  }
  const close = () => {
    request.current++
    setLoading(false)
    if (view.screen === 'import') finishImport()
    setView({ screen: 'home' })
    props.onClose()
  }
  function finishImport() {
    setPicked(null)
    props.onPendingDone()
  }

  const search = useSheetSearch('')
  const [text, setText] = useState('')
  const editor = (original?: LibraryContent) => setView({ screen: 'manual', original, seed: draftSeed(original) })
  const actions = { run, store, show, back, open: (id: string) => setView({ screen: 'item', id }) }
  const title =
    view.screen === 'hikes'
      ? 'BC hikes'
      : view.screen === 'manual'
        ? 'Manual entry'
        : view.screen === 'import'
          ? incoming?.kind === 'file' && /\.gpx$/i.test(incoming.name)
            ? 'Trail preview'
            : 'Shared list'
          : view.screen === 'item'
            ? props.trails
              ? 'Trail details'
              : 'Library item'
            : view.screen === 'list'
              ? 'List'
              : props.trails
                ? 'Trails'
                : 'Library'
  return (
    <Sheet
      visible={props.visible}
      title={title}
      full
      onClose={close}
      {...(view.screen === 'home'
        ? {
            search: {
              value: search,
              prompt: props.trails ? 'Search trails and viewpoints' : 'Search the library',
              hasText: !!text,
              onChange: setText,
            },
          }
        : {})}
    >
      {view.screen === 'home' &&
      props.tracking.session?.walk?.library &&
      records?.items.some((i) => i.id === props.tracking.session?.walk?.library?.id) ? (
        <FieldGroup.Section title="Background GPS">
          <ListItem onPress={() => setView({ screen: 'item', id: props.tracking.session!.walk!.library!.id })}>
            {(props.tracking.session.stopped ? 'Paused · ' : 'Recording · ') + props.tracking.session.walk.name}
          </ListItem>
        </FieldGroup.Section>
      ) : null}
      {error ? (
        <FieldGroup.Section>
          <Text>{error}</Text>
        </FieldGroup.Section>
      ) : !records ? (
        <FieldGroup.Section>
          <Text>Opening the library…</Text>
        </FieldGroup.Section>
      ) : view.screen === 'hikes' ? (
        <Hikes
          state={hikes}
          mapBounds={props.mapBounds}
          {...actions}
          rate={props.rate}
          edit={editor}
          openList={(id) => setView({ screen: 'list', id })}
        />
      ) : view.screen === 'manual' ? (
        <ManualTrail
          {...actions}
          draw={props.drawTrail}
          seed={view.seed}
          remember={(seed) => setView({ ...view, seed })}
          original={view.original}
          near={props.near}
        />
      ) : view.screen === 'import' && incoming ? (
        <ImportView
          store={store}
          records={records}
          incoming={incoming}
          run={run}
          show={show}
          done={(listId) => {
            finishImport()
            const content = incoming.kind === 'share' ? incoming.read.list.items : incoming.read.items
            const inTrails = props.trails && hasTrails(content)
            setView(listId && !inTrails ? { screen: 'list', id: listId } : { screen: 'home' })
          }}
        />
      ) : view.screen === 'item' ? (
        <ItemView
          tracking={props.tracking}
          edit={editor}
          rate={props.rate}
          key={view.id}
          trails={props.trails}
          near={props.near}
          downloads={props.downloads}
          openSaved={props.onOpenSaved}
          store={store}
          records={records}
          id={view.id}
          run={run}
          show={show}
          back={back}
          openList={(id) => setView({ screen: 'list', id })}
        />
      ) : view.screen === 'list' ? (
        <ListView
          rate={props.rate}
          key={view.id}
          store={store}
          records={records}
          id={view.id}
          run={run}
          show={show}
          back={back}
          openItem={(id) => setView({ screen: 'item', id })}
          downloads={props.downloads}
          openSaved={props.onOpenSaved}
        />
      ) : (
        <HomeView
          discover={() => {
            hikes.choose()
            setView({ screen: 'hikes' })
          }}
          manual={() => editor()}
          trails={props.trails}
          toggleTrails={() => props.setTrails(!props.trails)}
          loading={loading}
          rate={props.rate}
          store={store}
          records={records}
          text={text}
          near={props.near}
          run={run}
          openItem={(id) => setView({ screen: 'item', id })}
          openList={(id) => setView({ screen: 'list', id })}
          importFile={() =>
            void run(async () => {
              const id = ++request.current
              const file = await pickLibraryFile()
              if (!file || id !== request.current) return
              setPicked(file)
              setView({ screen: 'import' })
            })
          }
          openLink={(address) =>
            void run(async () => {
              if (loading) return
              const id = ++request.current
              setLoading(true)
              try {
                const file = await readLibraryAddress(address)
                if (id !== request.current) return
                setPicked(file)
                setView({ screen: 'import' })
              } catch (error) {
                if (id === request.current) throw error
              } finally {
                if (id === request.current) setLoading(false)
              }
            })
          }
        />
      )}
    </Sheet>
  )
}

type Run = (job: () => Promise<string | void>) => Promise<void>

function HomeView(props: {
  discover(): void
  manual(): void
  trails: boolean
  toggleTrails(): void
  loading: boolean
  store: LibraryStore
  rate?: PersonalRates
  records: LibraryRecords
  text: string
  near?: [number, number]
  run: Run
  openItem(id: string): void
  openList(id: string): void
  importFile(): void
  openLink(address: string): void
}) {
  const { store, records, run } = props
  const [kind, setKind] = useState<LibraryKind | typeof ALL>(ALL)
  const [folder, setFolder] = useState<string>(ALL)
  const [sort, setSort] = useState<LibrarySort>('updated')
  const [newFolder, setNewFolder] = useState('')
  const [newList, setNewList] = useState('')
  const [link, setLink] = useState('')
  const folderId = folder === ALL ? undefined : folder === TOP ? null : folder
  const nearest = sort === 'distance' && !props.near ? 'updated' : sort
  const items = useMemo(
    () =>
      queryItems(records.items, {
        text: props.text,
        kinds: kind === ALL ? undefined : [kind],
        folderId,
        sort: nearest,
        near: props.near,
      }),
    [records.items, props.text, kind, folderId, nearest, props.near],
  )
  const lists = records.lists.filter(
    (list) =>
      (folderId === undefined || list.folderId === folderId) &&
      (!props.text.trim() || list.name.toLowerCase().includes(props.text.trim().toLowerCase())),
  )
  const chosenFolder = records.folders.find((f) => f.id === folder)
  const imports = (
    <FieldGroup.Section title="Import">
      <Input label="GPX, trail page, trip or list link" initial="" change={setLink} max={8192} id="library-link" />
      {link.trim() ? (
        <ListItem
          testID="library-open-link"
          leading={<RowIcon name={ROW_ICONS.update} />}
          onPress={props.loading ? undefined : () => props.openLink(link)}
        >
          {props.loading ? 'Opening…' : 'Open link'}
        </ListItem>
      ) : null}
      <ListItem
        testID="library-import-file"
        leading={<RowIcon name={ROW_ICONS.open} />}
        onPress={props.loading ? undefined : props.importFile}
      >
        {props.trails ? 'Open GPX or shared list…' : 'Open a shared list or a GPX, KML, GeoJSON, FIT or TCX file…'}
      </ListItem>
      <FieldGroup.SectionFooter>
        <Text>
          Paste a direct HTTPS link to a GPX file or a Hiking Prince George trail page. Preview before saving. A shared
          list replaces your copy only when you confirm.
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
  if (props.trails)
    return (
      <>
        <FieldGroup.Section>
          <ListItem testID="discover-hikes" leading={<RowIcon name={ROW_ICONS.trail} />} onPress={props.discover}>
            Discover BC hikes
          </ListItem>
          <ListItem testID="manual-trail" leading={<RowIcon name={ROW_ICONS.add} />} onPress={props.manual}>
            Create manually
          </ListItem>
        </FieldGroup.Section>
        {imports}
        <Trails records={records} text={props.text} open={props.openItem} />
        <FieldGroup.Section>
          <ListItem testID="all-library" onPress={props.toggleTrails}>
            All library items
          </ListItem>
        </FieldGroup.Section>
      </>
    )
  return (
    <>
      <FieldGroup.Section>
        <ListItem testID="library-trails" leading={<RowIcon name={ROW_ICONS.trail} />} onPress={props.toggleTrails}>
          Trails and GPX
        </ListItem>
      </FieldGroup.Section>
      <FieldGroup.Section title="Show">
        <Picker
          testID="library-kind"
          accessibilityLabel="Kind"
          selectedValue={kind}
          onValueChange={(value: string) => setKind(value as LibraryKind | typeof ALL)}
        >
          <Picker.Item label="Every kind" value={ALL} />
          {LIBRARY_KINDS.map((k) => (
            <Picker.Item key={k} label={LIBRARY_KIND_LABELS[k] + 's'} value={k} />
          ))}
        </Picker>
        <Picker
          testID="library-folder"
          accessibilityLabel="Folder"
          selectedValue={folder}
          onValueChange={(value: string) => setFolder(value)}
        >
          <Picker.Item label="Every folder" value={ALL} />
          <Picker.Item label="Not in a folder" value={TOP} />
          {records.folders.map((f) => (
            <Picker.Item key={f.id} label={f.name} value={f.id} />
          ))}
        </Picker>
        <Picker
          testID="library-sort"
          accessibilityLabel="Sort"
          selectedValue={sort}
          onValueChange={(value: string) => setSort(value as LibrarySort)}
        >
          {(['updated', 'name', 'distance', 'kind', 'created'] as const).map((s) => (
            <Picker.Item key={s} label={LIBRARY_SORT_LABELS[s]} value={s} />
          ))}
        </Picker>
        {sort === 'distance' && !props.near ? (
          <FieldGroup.SectionFooter>
            <Text>Nearest needs your position. Showing recently changed instead.</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>

      <CheckInHere near={props.near} records={records} store={store} run={run} open={props.openItem} />

      <FieldGroup.Section title={`Lists (${lists.length})`}>
        {lists.map((list, i) => (
          <ListItem
            key={list.id}
            testID={'library-list-' + i}
            leading={<RowIcon name={ROW_ICONS.story} />}
            trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
            supportingText={<Supporting>{listSummary(list, records)}</Supporting>}
            onPress={() => props.openList(list.id)}
          >
            {list.name}
          </ListItem>
        ))}
        <Input label="New list name" initial="" change={setNewList} max={120} id="library-new-list-name" />
        <ListItem
          testID="library-new-list"
          leading={<RowIcon name={ROW_ICONS.add} />}
          onPress={() =>
            void run(async () => {
              const list = await store.createList(newList || 'New list', { folderId: folderId ?? null })
              haptic.done()
              props.openList(list.id)
            })
          }
        >
          New list
        </ListItem>
      </FieldGroup.Section>

      <FieldGroup.Section title={`Items (${items.length})`}>
        {!records.items.length ? (
          <Text>
            Save a note, a drawn line or area, or a GPS track from Notes with “Save to library”, or import a file below.
          </Text>
        ) : !items.length ? (
          <Text>Nothing matches.</Text>
        ) : null}
        {items.slice(0, 200).map((item, i) => (
          <ListItem
            key={item.id}
            testID={'library-item-' + i}
            trailing={<RowIcon name={ROW_ICONS.forward} tone="muted" />}
            supportingText={<Supporting>{describeItem(item, props.rate)}</Supporting>}
            onPress={() => props.openItem(item.id)}
          >
            {itemLabel(item)}
          </ListItem>
        ))}
        {items.length > 200 ? (
          <FieldGroup.SectionFooter>
            <Text>{`Showing 200 of ${items.length}. Search or filter to find the rest.`}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>

      <FieldGroup.Section title="Folders">
        <Input label="New folder name" initial="" change={setNewFolder} max={80} id="library-new-folder-name" />
        <ListItem
          testID="library-new-folder"
          leading={<RowIcon name={ROW_ICONS.open} />}
          onPress={() =>
            void run(async () => {
              const created = await store.createFolder(newFolder || 'New folder')
              setFolder(created.id)
              haptic.done()
            })
          }
        >
          New folder
        </ListItem>
        {chosenFolder ? (
          <DangerButton
            label="Delete this folder…"
            testID="library-delete-folder"
            onPress={() =>
              Alert.alert(
                'Delete folder “' + chosenFolder.name + '”?',
                'Its items and lists stay in the library, outside any folder.',
                [
                  { text: 'Keep', style: 'cancel' },
                  {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: () =>
                      void run(async () => {
                        await store.deleteFolder(chosenFolder.id)
                        setFolder(ALL)
                        haptic.warn()
                      }),
                  },
                ],
              )
            }
          />
        ) : null}
      </FieldGroup.Section>

      {imports}
    </>
  )
}

function listSummary(list: LibraryList, records: LibraryRecords) {
  const count = listItems(list, records.items).length
  const folder = records.folders.find((f) => f.id === list.folderId)?.name
  return [`${count} ${count === 1 ? 'item' : 'items'}`, folder, list.shareId ? 'shared' : '']
    .filter(Boolean)
    .join(' · ')
}

function FolderPicker(props: {
  records: LibraryRecords
  value: string | null
  testID: string
  onChange(folderId: string | null): void
}) {
  return (
    <Picker
      testID={props.testID}
      accessibilityLabel="Folder"
      selectedValue={props.value ?? TOP}
      onValueChange={(value: string) => props.onChange(value === TOP ? null : value)}
    >
      <Picker.Item label="Not in a folder" value={TOP} />
      {props.records.folders.map((f) => (
        <Picker.Item key={f.id} label={f.name} value={f.id} />
      ))}
    </Picker>
  )
}

function ItemView(props: {
  tracking: Props['tracking']
  edit(item: LibraryContent): void
  trails: boolean
  near?: [number, number]
  downloads: Downloads
  openSaved: Props['onOpenSaved']
  store: LibraryStore
  rate?: PersonalRates
  records: LibraryRecords
  id: string
  run: Run
  show(items: readonly LibraryContent[], title: string): void
  back(): void
  openList(id: string): void
}) {
  const { store, records, run } = props
  const { privacy } = useSharePrivacy()
  const item = records.items.find((i) => i.id === props.id)
  const places = useMemo(
    () => (item?.geometry?.type === 'LineString' ? trailPlaces(item, records) : []),
    [item, records],
  )
  const onMap = useMemo(() => (item ? [item, ...places] : []), [item, places])
  const [title, setTitle] = useState(item?.title ?? '')
  const [notes, setNotes] = useState(item?.notes ?? '')
  const [listId, setListId] = useState(records.lists[0]?.id ?? '')
  if (!item)
    return (
      <FieldGroup.Section>
        <Text>This item is no longer in the library.</Text>
        <ListItem testID="library-back" onPress={props.back}>
          Back to the library
        </ListItem>
      </FieldGroup.Section>
    )
  const stats = itemStats(item, 'hike', { rate: props.rate })
  const tripStreets = stats ? streetsAround(trailCoverage(item)) : null
  const inLists = records.lists.filter((l) => l.itemIds.includes(item.id))
  const dirty = title !== item.title || notes !== item.notes
  return (
    <>
      <FieldGroup.Section>
        <ListItem testID="library-back" onPress={props.back}>
          {props.trails ? 'Back to trails' : 'Back to the library'}
        </ListItem>
        {props.trails &&
        !restrictedReturn(item) &&
        (item.geometry?.type === 'LineString' || item.kind === 'waypoint') ? (
          <ListItem testID="trail-edit" onPress={() => props.edit(item)}>
            Edit a copy
          </ListItem>
        ) : null}
      </FieldGroup.Section>
      {stats ? (
        <>
          <FieldHikeTools
            tracking={props.tracking}
            key={item.id}
            item={item}
            stats={stats}
            store={store}
            records={records}
            run={run}
            streets={!!tripStreets && !!savedTripMap(props.downloads.areas, tripStreets)}
          />
          <TrailActions item={item} places={places} near={props.near} store={store} show={props.show} run={run} />
          <OfflineMap
            name={itemLabel(item)}
            items={onMap}
            trail={item}
            downloads={props.downloads}
            run={run}
            openSaved={props.openSaved}
          />
        </>
      ) : null}
      {item.geometry ? (
        <>
          <FieldGroup.Section title="Export">
            <ListItem
              testID="library-item-gpx"
              leading={<RowIcon name={ROW_ICONS.share} />}
              onPress={() => void run(() => exportLibraryGpx([item], itemLabel(item), privacy))}
            >
              Export GPX…
            </ListItem>
            <ListItem onPress={() => void run(() => exportLibraryGeoJson(onMap, itemLabel(item), privacy))}>
              Export GeoJSON with places…
            </ListItem>
            {places.length ? (
              <ListItem
                testID="trail-gpx-places"
                leading={<RowIcon name={ROW_ICONS.share} />}
                onPress={() => void run(() => exportLibraryGpx(onMap, itemLabel(item), privacy))}
              >
                {'Export GPX with ' + places.length + (places.length === 1 ? ' place…' : ' places…')}
              </ListItem>
            ) : null}
            <FieldGroup.SectionFooter>
              <Text>Exports the saved item. Check names, notes and exact locations before sharing.</Text>
            </FieldGroup.SectionFooter>
          </FieldGroup.Section>
          <SharePrivacySection id="library-item" lines="tracks" />
        </>
      ) : null}
      <FieldGroup.Section title={LIBRARY_KIND_LABELS[item.kind]}>
        {item.kind === 'waypoint' ? (
          <ListItem
            testID="library-viewpoint"
            leading={<RowIcon name={ROW_ICONS.place} />}
            onPress={() =>
              void run(async () => {
                const marked = isViewpoint(item)
                await store.update(item.id, { tags: toggleViewpointTags(item) })
                return marked ? 'Kept as a waypoint.' : 'Saved as a viewpoint.'
              })
            }
          >
            {isViewpoint(item) ? 'Remove viewpoint label' : 'Mark as viewpoint'}
          </ListItem>
        ) : null}
        <Input label="Name" initial={item.title} change={setTitle} max={120} id="library-item-title" />
        <Input label="Notes" initial={item.notes} change={setNotes} max={2000} lines={4} id="library-item-notes" />
        {dirty ? (
          <ListItem
            testID="library-item-save"
            leading={<RowIcon name={ROW_ICONS.selected} />}
            onPress={() =>
              void run(async () => {
                await store.update(item.id, { title, notes })
                haptic.done()
                return 'Saved.'
              })
            }
          >
            Save changes
          </ListItem>
        ) : null}
        <FolderPicker
          records={records}
          value={item.folderId}
          testID="library-item-folder"
          onChange={(folderId) => void run(async () => void (await store.move([item.id], folderId)))}
        />
        {item.source?.name || item.source?.attribution ? (
          <FieldGroup.SectionFooter>
            <Text>{[item.source.name, item.source.attribution].filter(Boolean).join(' · ')}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      <JournalSection key={item.visits?.length ?? 0} store={store} item={item} run={run} />
      {stats ? <ItemStatsSection item={item} stats={stats} rate={props.rate} /> : null}
      <FieldGroup.Section title="Lists">
        {inLists.map((l, i) => (
          <ListItem key={l.id} testID={'library-item-in-list-' + i} onPress={() => props.openList(l.id)}>
            {l.name}
          </ListItem>
        ))}
        {records.lists.length ? (
          <>
            <Picker
              testID="library-item-list-choice"
              accessibilityLabel="List"
              selectedValue={listId}
              onValueChange={(value: string) => setListId(value)}
            >
              {records.lists.map((l) => (
                <Picker.Item key={l.id} label={l.name} value={l.id} />
              ))}
            </Picker>
            <ListItem
              testID="library-item-add-to-list"
              leading={<RowIcon name={ROW_ICONS.add} />}
              onPress={() =>
                void run(async () => {
                  const list = await store.addToList(listId, [item.id])
                  haptic.done()
                  return 'Added to ' + list.name + '.'
                })
              }
            >
              Add to this list
            </ListItem>
          </>
        ) : null}
        <ListItem
          testID="library-item-new-list"
          leading={<RowIcon name={ROW_ICONS.add} />}
          onPress={() =>
            void run(async () => {
              const list = await store.createList(itemLabel(item), { itemIds: [item.id], folderId: item.folderId })
              props.openList(list.id)
            })
          }
        >
          New list with this item
        </ListItem>
      </FieldGroup.Section>
      <FieldGroup.Section>
        {item.geometry ? (
          <ListItem
            testID="library-item-show"
            leading={<RowIcon name={ROW_ICONS.place} />}
            onPress={() => props.show([item], itemLabel(item))}
          >
            Show on map
          </ListItem>
        ) : null}
        <DangerButton
          label="Delete…"
          testID="library-item-delete"
          onPress={() =>
            Alert.alert('Delete “' + itemLabel(item) + '”?', 'It is removed from the library and from every list.', [
              { text: 'Keep', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () =>
                  void run(async () => {
                    await store.delete([item.id])
                    haptic.warn()
                    props.back()
                  }),
              },
            ])
          }
        />
      </FieldGroup.Section>
    </>
  )
}

function ListView(props: {
  store: LibraryStore
  rate?: PersonalRates
  records: LibraryRecords
  id: string
  run: Run
  show(items: readonly LibraryContent[], title: string): void
  back(): void
  openItem(id: string): void
  downloads: Downloads
  openSaved: Props['onOpenSaved']
}) {
  const { store, records, run } = props
  const { privacy } = useSharePrivacy()
  const list = records.lists.find((l) => l.id === props.id)
  const [name, setName] = useState(list?.name ?? '')
  const [selected, setSelected] = useState<string | null>(null)
  if (!list)
    return (
      <FieldGroup.Section>
        <Text>This list is no longer in the library.</Text>
        <ListItem testID="library-back" onPress={props.back}>
          Back to the library
        </ListItem>
      </FieldGroup.Section>
    )
  const items = listItems(list, records.items)
  const index = items.findIndex((i) => i.id === selected)
  const move = (to: number) => void run(async () => void (await store.moveInList(list.id, selected!, to)))
  return (
    <>
      <FieldGroup.Section>
        <ListItem testID="library-back" onPress={props.back}>
          Back to the library
        </ListItem>
      </FieldGroup.Section>
      <FieldGroup.Section title="List">
        <Input label="List name" initial={list.name} change={setName} max={120} id="library-list-name" />
        {name !== list.name ? (
          <ListItem
            testID="library-list-save"
            leading={<RowIcon name={ROW_ICONS.selected} />}
            onPress={() => void run(async () => void (await store.updateList(list.id, { name })))}
          >
            Save name
          </ListItem>
        ) : null}
        <FolderPicker
          records={records}
          value={list.folderId}
          testID="library-list-folder"
          onChange={(folderId) => void run(async () => void (await store.updateList(list.id, { folderId })))}
        />
      </FieldGroup.Section>
      <FieldGroup.Section title={`Items in order (${items.length})`}>
        {!items.length ? <Text>Add items from an item’s page.</Text> : null}
        {items.map((item, i) => (
          <ListItem
            key={item.id}
            testID={'library-list-item-' + i}
            leading={item.id === selected ? <RowIcon name={ROW_ICONS.selected} /> : undefined}
            supportingText={<Supporting>{describeItem(item, props.rate)}</Supporting>}
            onPress={() => setSelected(item.id === selected ? null : item.id)}
          >
            {i + 1 + '. ' + itemLabel(item)}
          </ListItem>
        ))}
        {index >= 0 ? (
          <>
            <ListItem testID="library-list-up" onPress={index > 0 ? () => move(index - 1) : undefined}>
              Move up
            </ListItem>
            <ListItem testID="library-list-down" onPress={index < items.length - 1 ? () => move(index + 1) : undefined}>
              Move down
            </ListItem>
            <ListItem testID="library-list-open" onPress={() => props.openItem(selected!)}>
              Open item
            </ListItem>
            <ListItem
              testID="library-list-remove"
              onPress={() =>
                void run(async () => {
                  await store.removeFromList(list.id, [selected!])
                  setSelected(null)
                  return 'Removed from the list. The item stays in your library.'
                })
              }
            >
              Remove from list
            </ListItem>
          </>
        ) : items.length > 1 ? (
          <FieldGroup.SectionFooter>
            <Text>Tap an item to move it, open it or take it out of the list.</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      <OfflineMap name={list.name} items={items} {...props} />
      <FieldGroup.Section title="Share">
        {items.length ? (
          <ListItem
            testID="library-list-show"
            leading={<RowIcon name={ROW_ICONS.place} />}
            onPress={() => props.show(items, list.name)}
          >
            Show on map
          </ListItem>
        ) : null}
        {items.length ? (
          <>
            <ListItem
              testID="library-list-gpx"
              leading={<RowIcon name={ROW_ICONS.share} />}
              onPress={() => void run(() => exportLibraryGpx(items, list.name, privacy))}
            >
              Export GPX…
            </ListItem>
            <ListItem onPress={() => void run(() => exportLibraryGeoJson(items, list.name, privacy))}>
              Export GeoJSON…
            </ListItem>
          </>
        ) : null}
        <ListItem
          testID="library-list-share"
          leading={<RowIcon name={ROW_ICONS.share} />}
          onPress={() => void run(() => shareLibraryList(store, list, privacy))}
        >
          Share list link…
        </ListItem>
        <ListItem
          testID="library-list-share-file"
          leading={<RowIcon name={ROW_ICONS.share} />}
          onPress={() => void run(() => shareLibraryFile(store, list, privacy))}
        >
          Share as a file…
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>
            {(isPrivate(privacy)
              ? 'A private copy leaves out what you choose below.'
              : 'A share is a copy: names, notes and exact places, nothing that links back to this phone.') +
              ' A long list goes as a file, and a link may simplify lines to fit.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
      <SharePrivacySection id="library" lines="tracks" />
      <FieldGroup.Section>
        <DangerButton
          label="Delete list…"
          testID="library-list-delete"
          onPress={() =>
            Alert.alert('Delete list “' + list.name + '”?', 'Its items stay in the library.', [
              { text: 'Keep', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: () =>
                  void run(async () => {
                    await store.deleteList(list.id)
                    haptic.warn()
                    props.back()
                  }),
              },
            ])
          }
        />
      </FieldGroup.Section>
    </>
  )
}

/** The streets round a list's places, kept on this phone. A trip's places open the same way. */
function OfflineMap({
  trail,
  name,
  items,
  downloads,
  run,
  openSaved,
}: {
  name: string
  trail?: LibraryItem
  items: readonly LibraryItem[]
  downloads: Downloads
  run: Run
  openSaved: Props['onOpenSaved']
}) {
  const points = useMemo(() => (trail ? trailCoverage(trail) : listPoints(items)), [items, trail])
  const plan = useMemo(() => streetsAround(points), [points])
  if (!points.length)
    return trail ? (
      <FieldGroup.Section title="Offline map">
        <Text>Choose a shorter trail to save the map for offline.</Text>
      </FieldGroup.Section>
    ) : null
  const saved = plan && savedTripMap(downloads.areas, plan)
  const { progress } = downloads
  return (
    <FieldGroup.Section title="Offline map">
      {!plan ? (
        <Text>These places are too many or too far apart to keep one map for.</Text>
      ) : progress ? (
        <>
          <Text>{`Saving ${downloads.jobName} · ${progress.done} of ${progress.total} tiles`}</Text>
          <ListItem testID="library-list-offline-cancel" onPress={downloads.cancel}>
            Cancel download
          </ListItem>
        </>
      ) : saved ? (
        <ListItem
          testID="library-list-offline-open"
          leading={<RowIcon name={ROW_ICONS.offline} />}
          supportingText={<Supporting>{(saved.bytes / 1e6).toFixed(1) + ' MB on this phone'}</Supporting>}
          onPress={() => void run(() => openSaved(saved, libraryMapData(items, name)))}
        >
          Open the offline map
        </ListItem>
      ) : (
        <ListItem
          testID="library-list-offline-save"
          leading={<RowIcon name={ROW_ICONS.update} />}
          onPress={() =>
            void run(async () => {
              if (await downloads.start(tripMapDownload(name, points, plan))) {
                haptic.done()
                return 'Saved the map of ' + name + ' for offline.'
              }
            })
          }
        >
          Save the map for offline
        </ListItem>
      )}
      <FieldGroup.SectionFooter>
        <Text>
          {trail
            ? 'Keeps streets along this trail, up to 40 MB. Reopen here to see the trail and nearby places.'
            : 'The list is on this phone. Save streets around its places, up to 40 MB. Open an individual trail to save the map along its route.'}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}

function ImportView(props: {
  store: LibraryStore
  records: LibraryRecords
  incoming: PendingImport
  run: Run
  show(items: readonly LibraryContent[], title: string): void
  done(listId?: string): void
}) {
  const { store, records, incoming, run } = props
  const plan = useMemo(
    () => (incoming.kind === 'share' ? planListImport(records, incoming.read) : null),
    [incoming, records],
  )
  const name = incoming.kind === 'share' ? incoming.read.list.name : incoming.name.replace(/\.[^.]+$/, '')
  const items = useMemo<readonly LibraryContent[]>(
    () =>
      incoming.kind === 'share'
        ? incoming.read.list.items
        : incoming.read.items.map((input) => normaliseContent(input)).filter((c): c is LibraryContent => !!c),
    [incoming],
  )
  const summary = plan
    ? describeImport(plan)
    : incoming.kind === 'share'
      ? ''
      : (items.length === 1 ? '1 item' : `${items.length} items`) +
        (incoming.read.skipped ? ` · ${incoming.read.skipped} skipped` : '')
  return (
    <>
      <FieldGroup.Section title={name}>
        <Text>{summary}</Text>
        {items.slice(0, 4).map((item, i) => (
          <ListItem
            key={i}
            testID={'library-import-item-' + i}
            leading={<RowIcon name={item.geometry?.type === 'LineString' ? ROW_ICONS.trail : ROW_ICONS.place} />}
            supportingText={
              <Supporting>
                {trailSummary(item)?.text ?? (isViewpoint(item) ? VIEWPOINT : LIBRARY_KIND_LABELS[item.kind])}
              </Supporting>
            }
            onPress={item.geometry ? () => props.show([item], itemLabel(item)) : undefined}
          >
            {itemLabel(item)}
          </ListItem>
        ))}
        {items.length > 4 ? (
          <FieldGroup.SectionFooter>
            <Text>{`+ ${items.length - 4} more`}</Text>
          </FieldGroup.SectionFooter>
        ) : null}
      </FieldGroup.Section>
      <FieldGroup.Section>
        <ListItem
          testID="library-import-show"
          leading={<RowIcon name={ROW_ICONS.place} />}
          onPress={() => props.show(items, name)}
        >
          Show on map
        </ListItem>
        <ListItem
          testID="library-import-save"
          leading={<RowIcon name={ROW_ICONS.add} />}
          onPress={() =>
            void run(async () => {
              if (plan) {
                const list = await store.importList(plan)
                haptic.done()
                props.done(list.id)
                return plan.replaces ? 'Replaced your copy of ' + list.name + '.' : 'Saved ' + list.name + '.'
              }
              if (incoming.kind !== 'file') return
              const saved = await store.save(incoming.read.items, { dedupe: true })
              const list = await store.createList(name, { itemIds: saved.map((s) => s.item.id) })
              haptic.done()
              props.done(list.id)
              return 'Saved ' + list.name + '.'
            })
          }
        >
          {plan?.replaces ? 'Replace my copy' : 'Save to library'}
        </ListItem>
        <ListItem testID="library-import-cancel" onPress={() => props.done()}>
          Not now
        </ListItem>
        <FieldGroup.SectionFooter>
          <Text>Show on map lets you preview without saving. A saved copy stays in your library.</Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}

/** Heights sampled for lines without their own, by content: an item opened again is not asked for twice. */
const sampledHeights = new Map<string, SampledLine>()
const noScrub = async () => {}

/**
 * A line without heights is sampled once from Open-Meteo's terrain heights when its page opens, as the trail
 * sheet estimates its profile; nothing is fetched for the lists. Null while sampling, or when it failed.
 */
function useEstimate(item: LibraryItem, own: ItemStats) {
  const key = item.contentHash
  const [requested, request] = useState('')
  const wanted = own.heights === 'none' && requested === key
  const [state, setState] = useState<{ key: string; error?: string }>()
  useEffect(() => {
    if (!wanted || sampledHeights.has(key)) return
    const line = itemLine(item)
    if (!line) return
    const controller = new AbortController()
    sampleLineElevation(line.points, openMeteoSampler({ fetch }), { signal: controller.signal })
      .then((sampled) => {
        sampledHeights.set(key, sampled)
        setState({ key })
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) setState({ key, error: e.message })
      })
    return () => controller.abort()
  }, [wanted, key, item])
  const sampled = wanted ? sampledHeights.get(key) : undefined
  return {
    sampled,
    estimate: () => request(key),
    estimating: wanted && !sampled && state?.key !== key,
    error: state?.key === key ? state.error : undefined,
  }
}

function ItemStatsSection({ item, stats: own, rate }: { item: LibraryItem; stats: ItemStats; rate?: PersonalRates }) {
  const { sampled, estimating, error, estimate } = useEstimate(item, own)
  const stats = sampled ? estimatedStats(sampled, own.activity, { rate }) : own
  const samples = stats.heights === 'none' ? null : evenElevations(stats.profile, 80)
  const climbed = stats.gainMetres !== null && stats.lossMetres !== null
  return (
    <FieldGroup.Section title="Distance and time">
      {stats.heights === 'none' && !estimating ? (
        <ListItem onPress={estimate}>Estimate heights · send line to Open-Meteo</ListItem>
      ) : null}
      <ProfileSummary
        stats={[
          ['Distance', (stats.lengthMetres / 1000).toFixed(2) + ' km'],
          ...(climbed
            ? ([
                ['Climb', Math.round(stats.gainMetres!) + ' m'],
                ['Descent', Math.round(stats.lossMetres!) + ' m'],
              ] as const)
            : []),
          ['Hiking time', stats.heights === 'none' ? 'Unknown' : formatDuration(stats.hours) || '—'],
        ]}
        chart={
          samples
            ? {
                routeKey: item.id,
                samples,
                distance: stats.lengthMetres,
                onScrub: noScrub,
                testID: 'library-item-profile',
              }
            : undefined
        }
      />
      <FieldGroup.SectionFooter>
        <Text>
          {(estimating
            ? 'Estimating the climb from terrain heights…'
            : stats.heights === 'recorded'
              ? 'Climb from the heights recorded with the line. An estimate without breaks or conditions.'
              : stats.heights === 'estimated'
                ? 'Climb estimated from terrain heights: ' +
                  stats.profile.credit +
                  '. An estimate without breaks or conditions.'
                : 'This line has no heights' +
                  (error ? ' and none could be read (' + error + ')' : '') +
                  '. Time unavailable without elevation.') +
            (stats.personal
              ? ' Hiking time uses your accepted Munter rate (Measurements, Personal Munter rates).'
              : ' Hiking time by the Munter method.')}
        </Text>
      </FieldGroup.SectionFooter>
    </FieldGroup.Section>
  )
}
