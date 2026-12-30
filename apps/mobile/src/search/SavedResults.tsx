import { useEffect, useMemo, useState } from 'react'
import { Alert } from 'react-native'
import { FieldGroup, ListItem, Text } from '@expo/ui'
import { formatTrackDistance } from '@/lib/activity/format'
import { mapApp } from '@/lib/mapApps/catalogue'
import type { MiniMapRow } from '@/lib/mapApps/miniMapIndex'
import type { Place, SavedPlace } from '@/lib/mapApps/places'
import {
  SEARCH_DISTANCES_KM,
  SEARCH_TOPIC_LABELS,
  SEARCH_TOPICS,
  searchOffline,
  type SearchIndex,
  type SearchTopic,
} from '@/lib/offlineSearch'
import type { FieldNote } from '@/lib/fieldNotes/notebook'
import type { LibraryContent } from '@/lib/library/model'
import type { OutdoorsPlan } from '@/maps/outdoors/planModel'
import { Menu } from '../components/native/Menu'
import { ROW_ICONS, RowIcon } from '../components/native/RowIcon'
import { Supporting } from '../components/native/Supporting'
import { MapIcon } from '../features/map/MapCatalogue'
import { useLibrary } from '../library/useLibrary'
import { readMiniMapIndex, type SavedMiniApp } from '../miniapps/files'
import type { Area } from '../offline/area'
import { readArea } from '../offline/files'
import { ownIndex, recordIndexes, type SearchRef } from './sources'

/** What the search reads beside the downloads, and how it shows what a tab cannot open itself. */
export interface SavedSearch {
  miniMaps: readonly SavedMiniApp[]
  plan?: OutdoorsPlan
  notes(): FieldNote[]
  /** Where distances are measured from: the phone, or the map's centre without a position. */
  origin(): { at: [number, number]; phone: boolean } | undefined
  showItem(item: LibraryContent): void
  showNote(note: FieldNote): void
  openMiniMap(app: SavedMiniApp, focus?: MiniMapRow): void
  showRecord(area: Area, place: Place): Promise<void>
}

const icons: Record<SearchRef['type'], (typeof ROW_ICONS)[keyof typeof ROW_ICONS]> = {
  favourite: ROW_ICONS.place,
  download: ROW_ICONS.offline,
  'mini-map': ROW_ICONS.offline,
  item: ROW_ICONS.place,
  note: ROW_ICONS.place,
  record: ROW_ICONS.place,
  feature: ROW_ICONS.trail,
}
const PAGE = 25

/** Everything saved on this phone that matches: `@/lib/offlineSearch`, with no network. */
export function SavedResults({
  text,
  favourites,
  downloads,
  search,
  showFavourite,
  useArea,
}: {
  text: string
  favourites: readonly SavedPlace[]
  downloads: readonly Area[]
  search: SavedSearch
  showFavourite(item: SavedPlace): void
  useArea(area: Area): Promise<unknown>
}) {
  const { records: library } = useLibrary(true)
  const [topic, setTopic] = useState<SearchTopic>()
  const [withinKm, setWithin] = useState<number>()
  const [limit, show] = useState(PAGE)
  const [read, setRead] = useState<{ indexes: SearchIndex<SearchRef>[]; unread: string[]; done: boolean }>({
    indexes: [],
    unread: [],
    done: false,
  })
  const { miniMaps, plan } = search
  // Read when a search starts: this list is mounted for one search only, and a moving fix would reorder it.
  const [notes] = useState(search.notes)
  const [origin] = useState(search.origin)
  const near = origin?.at
  const own = useMemo(
    () => ownIndex({ favourites, downloads, miniMaps, library: library?.items ?? [], plan, notes }),
    [favourites, downloads, miniMaps, library, plan, notes],
  )
  useEffect(() => {
    const c = new AbortController()
    void recordIndexes(downloads, miniMaps, c.signal, (indexes, unread) =>
      setRead({ indexes, unread, done: false }),
    ).then(() => {
      if (!c.signal.aborted) setRead((r) => ({ ...r, done: true }))
    })
    return () => c.abort()
  }, [downloads, miniMaps])
  const result = useMemo(
    () =>
      searchOffline([own, ...read.indexes], {
        text,
        topic,
        near,
        withinM: withinKm && withinKm * 1000,
        limit,
      }),
    [own, read.indexes, text, topic, near, withinKm, limit],
  )

  async function open(ref: SearchRef) {
    try {
      switch (ref.type) {
        case 'favourite':
          return showFavourite(ref.item)
        case 'download':
          return void (await useArea(ref.area))
        case 'mini-map':
          return search.openMiniMap(ref.app)
        case 'item':
          if (!ref.item.geometry)
            return Alert.alert(ref.item.title || 'Note', ref.item.notes || 'It has no place on the map.')
          return search.showItem(ref.item)
        case 'note':
          return search.showNote(ref.note)
        case 'record':
          return await search.showRecord(ref.area, (await readArea(ref.area)).places[ref.index])
        case 'feature': {
          const row = (await readMiniMapIndex(ref.app))?.find((r) => r.id === ref.id && r.layer === ref.layer)
          return search.openMiniMap(ref.app, row)
        }
      }
    } catch (e) {
      Alert.alert('Could not open', (e as Error).message)
    }
  }

  const count = result.total === 1 ? '1 result' : result.total.toLocaleString() + ' results'
  const distances = near ? SEARCH_DISTANCES_KM : []
  return (
    <>
      <FieldGroup.Section>
        <Menu
          title="Show"
          testID="saved-search-topic"
          options={['Everything', ...SEARCH_TOPICS.map((t) => SEARCH_TOPIC_LABELS[t])]}
          value={topic ? 1 + SEARCH_TOPICS.indexOf(topic) : 0}
          onChange={(i) => setTopic(SEARCH_TOPICS[i - 1])}
        />
        {distances.length ? (
          <Menu
            title={origin?.phone ? 'Distance from you' : 'Distance from map centre'}
            testID="saved-search-distance"
            options={['Any', ...distances.map((km) => 'Within ' + km + ' km')]}
            value={withinKm ? 1 + distances.findIndex((km) => km === withinKm) : 0}
            onChange={(i) => setWithin(distances[i - 1])}
          />
        ) : null}
      </FieldGroup.Section>
      <FieldGroup.Section title={result.total ? count : undefined}>
        {result.corrected ? <Text>{'Showing results for “' + result.corrected + '”'}</Text> : null}
        {result.hits.map(({ doc, distanceM }, i) => (
          <ListItem
            key={i}
            testID={'saved-result-' + i}
            leading={
              doc.ref.type === 'favourite' ? (
                <MapIcon app={mapApp(doc.ref.item.mode)} size={28} />
              ) : (
                <RowIcon name={doc.topics.includes('trails') ? ROW_ICONS.trail : icons[doc.ref.type]} />
              )
            }
            supportingText={
              <Supporting>
                {[distanceM === undefined ? undefined : formatTrackDistance(distanceM, 'metric'), doc.source]
                  .filter(Boolean)
                  .join(' · ')}
              </Supporting>
            }
            onPress={() => void open(doc.ref)}
          >
            {doc.title}
          </ListItem>
        ))}
        {result.total > limit ? <ListItem onPress={() => show(limit + PAGE)}>More results</ListItem> : null}
        {!result.total && read.done ? <Text>Nothing saved on this phone matches.</Text> : null}
        {!read.done ? <Text>Reading downloaded maps…</Text> : null}
        <FieldGroup.SectionFooter>
          <Text>
            {(read.unread.length ? 'Could not read ' + read.unread.join(', ') + '. ' : '') +
              'Searches your library, notes, trip, favourites and what is inside downloaded maps. Works without a connection.'}
          </Text>
        </FieldGroup.SectionFooter>
      </FieldGroup.Section>
    </>
  )
}
